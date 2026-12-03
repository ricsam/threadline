import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { requireMemberManagement } from "./workspaces";
import { completeViewPermissions, readViewPermissions, saveMemberViewPermissions, sharedViewChoices, viewPermissionFields, type StoredViewPermissions } from "./view-permissions";
import type { ViewPermissions } from "../shared/views";
import type { AppEnv } from "./api-access";
import type { User, Workspace, WorkspacePermissions } from "../shared/types";
import type { AccessWorkspace, BulkMemberChange, UserAccessProfile, UserMembership } from "../shared/user-management";

const permission = z.enum(["none", "read", "create-issue", "read+create-issue", "full"]);
const role = z.enum(["admin", "member"]);
const ids = z.array(z.string().min(1).max(100)).min(1).max(100)
  .refine((values) => new Set(values).size === values.length);
const fields = {
  ...viewPermissionFields,
  userIds: ids,
  action: z.enum(["add", "update", "remove"]),
  role: role.optional(),
  defaultAccess: permission.optional(),
  projectAccess: z.array(z.object({ projectId: z.string().min(1).max(100), access: permission.nullable() }).strict())
    .min(1).max(1000).refine((rows) => new Set(rows.map((row) => row.projectId)).size === rows.length).optional(),
};
const meaningful = (input: BulkMemberChange) => {
  const hasFields = input.role !== undefined || input.defaultAccess !== undefined || input.projectAccess !== undefined || input.viewScope !== undefined;
  return input.action === "remove" ? !hasFields : input.action === "update" ? hasFields : true;
};
const bulk = z.object(fields).strict().refine(completeViewPermissions).refine(meaningful);
const adminBulk = z.object({ ...fields, workspaceIds: ids }).strict().refine(completeViewPermissions).refine(meaningful)
  .refine((input) => input.userIds.length * input.workspaceIds.length <= 1000);
const addEmails = z.object({
  emails: z.array(z.string().trim().pipe(z.email().max(254)).transform((value) => value.toLowerCase()))
    .min(1).max(100).refine((values) => new Set(values).size === values.length),
  role: role.optional(), defaultAccess: permission.optional(), ...viewPermissionFields,
}).strict().refine(completeViewPermissions);
const fail = (status: 400 | 403 | 404 | 409, message: string): never => { throw new HTTPException(status, { message }); };
type Membership = { role: "admin" | "member"; defaultAccess: WorkspacePermissions };

export function registerUserManagement(app: Hono<AppEnv>, db: Database,
  getWorkspace: (slug: string, user: User, management?: boolean) => Workspace) {
  // Reload the actor inside every mutation transaction: middleware's snapshot
  // may predate an awaited request body or a simultaneous role revocation.
  const actor = (userId: string): User => (db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(userId) as User | null)
    ?? fail(403, "Account no longer available");
  const requireAdmin = (userId: string) => {
    if (actor(userId).role !== "admin") fail(403, "System administrator required");
  };
  const managed = (slug: string, userId: string) => getWorkspace(slug, actor(userId), true);

  // The caller holds an IMMEDIATE transaction and has authorized every scope.
  // Count membership pairs whose stored configuration actually changed, once
  // per pair, even when both membership columns and several overrides change.
  function apply(workspaceIds: string[], input: BulkMemberChange, canAdminister: boolean) {
    for (const workspaceId of workspaceIds)
      if (!db.query("SELECT 1 FROM workspaces WHERE id=?").get(workspaceId)) fail(404, "Workspace not found");
    for (const userId of input.userIds)
      if (!db.query("SELECT 1 FROM users WHERE id=?").get(userId)) fail(404, "User not found");
    const patches = new Map<string, NonNullable<BulkMemberChange["projectAccess"]>>();
    for (const patch of input.projectAccess ?? []) {
      const project = db.query("SELECT workspaceId FROM projects WHERE id=?").get(patch.projectId) as { workspaceId: string } | null;
      if (!project || !workspaceIds.includes(project.workspaceId)) return fail(400, "Unknown project in selected workspaces");
      const rows = patches.get(project.workspaceId) ?? [];
      rows.push(patch);
      patches.set(project.workspaceId, rows);
    }
    const viewSelections = new Map<string, string[]>();
    for (const id of input.viewIds ?? []) {
      const view = db.query("SELECT workspaceId FROM views WHERE id=? AND visibility='workspace'").get(id) as { workspaceId: string } | null;
      if (!view || !workspaceIds.includes(view.workspaceId)) return fail(400, "Unknown shared view in selected workspaces");
      viewSelections.set(view.workspaceId, [...(viewSelections.get(view.workspaceId) ?? []), id]);
    }
    let changed = 0;
    for (const workspaceId of workspaceIds) {
      const { ownerId } = db.query("SELECT ownerId FROM workspaces WHERE id=?").get(workspaceId) as { ownerId: string | null };
      const hadAdministrator = !!db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND role='admin'").get(workspaceId);
      for (const userId of input.userIds) {
        const old = db.query("SELECT role,defaultAccess FROM workspace_members WHERE workspaceId=? AND userId=?")
          .get(workspaceId, userId) as Membership | null;
        if (input.action === "add" && old) continue; // Strictly insert-only, including overrides.
        if (input.action !== "add" && !old) fail(409, "Every selected user must be a member of every selected workspace");
        requireMemberManagement({ ownerId, canAdminister }, userId, old?.role, input.role, input.action === "remove");
        if (input.action === "remove") {
          db.query("DELETE FROM workspace_members WHERE workspaceId=? AND userId=?").run(workspaceId, userId);
          changed++;
          continue;
        }
        const nextRole = input.role ?? old?.role ?? "member";
        const nextDefault = input.defaultAccess ?? old?.defaultAccess ?? "none";
        let dirty = !old || nextRole !== old.role || nextDefault !== old.defaultAccess;
        if (!old) db.query("INSERT INTO workspace_members (workspaceId,userId,role,defaultAccess) VALUES (?,?,?,?)")
          .run(workspaceId, userId, nextRole, nextDefault);
        else if (dirty) db.query("UPDATE workspace_members SET role=?,defaultAccess=? WHERE workspaceId=? AND userId=?")
          .run(nextRole, nextDefault, workspaceId, userId);
        for (const patch of patches.get(workspaceId) ?? []) {
          const before = db.query("SELECT access FROM workspace_project_access WHERE workspaceId=? AND userId=? AND projectId=?")
            .get(workspaceId, userId, patch.projectId) as { access: WorkspacePermissions } | null;
          if ((before?.access ?? null) === patch.access) continue;
          if (patch.access === null) db.query("DELETE FROM workspace_project_access WHERE workspaceId=? AND userId=? AND projectId=?")
            .run(workspaceId, userId, patch.projectId);
          else db.query(`INSERT INTO workspace_project_access (workspaceId,userId,projectId,access) VALUES (?,?,?,?)
            ON CONFLICT(workspaceId,userId,projectId) DO UPDATE SET access=excluded.access`)
            .run(workspaceId, userId, patch.projectId, patch.access);
          dirty = true;
        }
        if (input.viewScope !== undefined) {
          const next: ViewPermissions = { viewScope: input.viewScope, viewPermission: input.viewPermission!, viewIds: viewSelections.get(workspaceId) ?? [] };
          const stored = db.query("SELECT viewScope,viewPermission,viewIds FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, userId) as StoredViewPermissions;
          const previous = readViewPermissions(db, workspaceId, stored);
          if (previous.viewScope !== next.viewScope || previous.viewPermission !== next.viewPermission || JSON.stringify([...previous.viewIds].sort()) !== JSON.stringify([...next.viewIds].sort())) dirty = true;
          saveMemberViewPermissions(db, workspaceId, userId, next);
        }
        if (dirty) changed++;
      }
      // Evaluate the final state, not each selected administrator individually.
      // Add cannot remove an administrator. Legacy/fresh Default workspaces may
      // have no explicit admin yet; ordinary member edits must still work there.
      if (hadAdministrator && input.action !== "add" && !db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND role='admin'").get(workspaceId))
        fail(409, "Workspace must retain an administrator");
    }
    return { ok: true as const, changed };
  }

  app.get("/api/admin/user-management", (c) => {
    requireAdmin(c.get("user").id);
    const users = db.query("SELECT id,name,email,role,createdAt FROM users ORDER BY name,id").all() as User[];
    const workspaces = (db.query("SELECT id,slug,name FROM workspaces ORDER BY name,id").all() as Omit<AccessWorkspace, "projects">[])
      .map((workspace) => ({ ...workspace, projects: db.query("SELECT id,slug,name,archivedAt FROM projects WHERE workspaceId=? ORDER BY name,id")
        .all(workspace.id) as AccessWorkspace["projects"], views: sharedViewChoices(db, workspace.id) }));
    return c.json({ users, workspaces });
  });
  app.get("/api/admin/users/:userId", (c) => {
    requireAdmin(c.get("user").id);
    const user = db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(c.req.param("userId")) as User | null;
    if (!user) return fail(404, "User not found");
    const memberships = (db.query("SELECT workspaceId,role,defaultAccess,viewScope,viewPermission,viewIds FROM workspace_members WHERE userId=? ORDER BY workspaceId")
      .all(user.id) as (Omit<UserMembership, "projectAccess" | "isOwner" | "viewIds"> & StoredViewPermissions)[]).map((membership) => ({ ...membership,
        ...readViewPermissions(db, membership.workspaceId, membership),
        isOwner: !!db.query("SELECT 1 FROM workspaces WHERE id=? AND ownerId=?").get(membership.workspaceId, user.id),
        projectAccess: db.query("SELECT projectId,access FROM workspace_project_access WHERE workspaceId=? AND userId=? ORDER BY projectId")
          .all(membership.workspaceId, user.id) as UserMembership["projectAccess"],
      }));
    return c.json({ user, memberships } satisfies UserAccessProfile);
  });
  app.post("/api/admin/users/bulk", async (c) => {
    requireAdmin(c.get("user").id);
    const input = adminBulk.parse(await c.req.json().catch(() => null));
    return c.json(db.transaction(() => {
      requireAdmin(c.get("user").id);
      return apply(input.workspaceIds, input, true);
    }).immediate());
  });
  app.post("/api/workspaces/:slug/members/bulk", async (c) => {
    managed(c.req.param("slug"), c.get("user").id);
    const input = bulk.parse(await c.req.json().catch(() => null));
    if (input.action === "add") fail(400, "Add workspace members by email instead");
    return c.json(db.transaction(() => {
      const workspace = managed(c.req.param("slug"), c.get("user").id);
      return apply([workspace.id], input, workspace.canAdminister);
    }).immediate());
  });
  app.post("/api/workspaces/:slug/members/add", async (c) => {
    managed(c.req.param("slug"), c.get("user").id);
    const input = addEmails.parse(await c.req.json().catch(() => null));
    return c.json(db.transaction(() => {
      const workspace = managed(c.req.param("slug"), c.get("user").id);
      const userIds = input.emails.map((email) => {
        const user = db.query("SELECT id FROM users WHERE email=?").get(email) as { id: string } | null;
        if (!user) return fail(400, `No registered account for ${email}; invite this email instead`);
        return user.id;
      });
      return apply([workspace.id], { action: "add", userIds, role: input.role, defaultAccess: input.defaultAccess,
        viewScope: input.viewScope, viewPermission: input.viewPermission, viewIds: input.viewIds }, workspace.canAdminister);
    }).immediate());
  });
}
