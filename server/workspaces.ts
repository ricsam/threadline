import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "./api-access";
import { completeViewPermissions, defaultViewPermissions, readViewPermissions, saveMemberViewPermissions, sharedViewChoices, validateViewPermissions, viewPermissionFields, type StoredViewPermissions } from "./view-permissions";
import type { ViewPermissions } from "../shared/views";
import type { User, Workspace, WorkspaceMember, WorkspaceInvitation, WorkspaceProjectAccess } from "../shared/types";

export const workspaceSlugField = z.string().min(1).max(70).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const name = z.string().trim().min(1).max(100);
const visibility = z.enum(["public", "hidden"]);
const defaultAccess = z.enum(["none", "read", "create-issue", "read+create-issue", "full"]);
const projectAccess = z.array(z.object({ projectId: z.string().min(1).max(100), access: defaultAccess }).strict()).max(1000)
  .refine((rows) => new Set(rows.map((row) => row.projectId)).size === rows.length);
const permissions = z.object({ defaultAccess, projectAccess: projectAccess.default([]), ...viewPermissionFields });
type WorkspaceRow = Pick<Workspace, "id" | "slug" | "name" | "visibility" | "ownerId">;
type InvitationRow = Omit<WorkspaceInvitation, "projectAccess" | "viewIds"> & { workspaceId: string; projectAccess: string; viewIds: string };
const notFound = (): never => { throw new HTTPException(404, { message: "Workspace not found" }); };
const forbidden = (): never => { throw new HTTPException(403, { message: "Workspace administrator or owner required" }); };

/** Shared by individual and bulk member routes; called inside their transaction. */
export function requireMemberManagement(workspace: Pick<Workspace, "canAdminister" | "ownerId">, userId: string, oldRole?: string, nextRole?: string, removing = false) {
  if (!workspace.canAdminister && (oldRole === "admin" || nextRole !== undefined))
    throw new HTTPException(403, { message: "Only administrators can manage workspace administrator roles or members" });
  if (removing && workspace.ownerId === userId)
    throw new HTTPException(409, { message: "Clear or transfer workspace ownership before removing its owner" });
}

export function workspaceService(db: Database) {
  function serialize(row: WorkspaceRow, user: User): Workspace {
    const membership = db.query("SELECT role,defaultAccess FROM workspace_members WHERE workspaceId=? AND userId=?")
      .get(row.id, user.id) as Pick<Workspace, "role" | "defaultAccess"> | null;
    const canAdminister = user.role === "admin" || membership?.role === "admin";
    return { id: row.id, slug: row.slug, name: row.name, visibility: row.visibility, ownerId: row.ownerId,
      role: membership?.role ?? null, defaultAccess: membership?.defaultAccess ?? "none",
      canAdminister, canManage: canAdminister || (membership !== null && row.ownerId === user.id) };
  }
  function get(slug: string, user: User, management = false): Workspace {
    const row = db.query("SELECT * FROM workspaces WHERE slug=?").get(slug) as WorkspaceRow | null;
    if (!row) return notFound();
    const workspace = serialize(row, user);
    if (workspace.visibility === "hidden" && workspace.role === null && !workspace.canManage) return notFound();
    if (management && !workspace.canManage) forbidden();
    return workspace;
  }
  // Recheck authority after awaited request bodies, inside write transactions.
  function actor(user: User): User {
    const current = db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(user.id) as User | null;
    if (!current) throw new HTTPException(403, { message: "Account no longer available" });
    return current;
  }
  function grants(workspaceId: string, userId: string): WorkspaceProjectAccess[] {
    return db.query("SELECT projectId,access FROM workspace_project_access WHERE workspaceId=? AND userId=? ORDER BY projectId")
      .all(workspaceId, userId) as WorkspaceProjectAccess[];
  }
  function member(workspaceId: string, userId: string): WorkspaceMember {
    const row = db.query(`SELECT u.id,u.id AS userId,u.name,u.email,u.role AS systemRole,m.role,m.defaultAccess,m.viewScope,m.viewPermission,m.viewIds FROM workspace_members m
      JOIN users u ON u.id=m.userId WHERE m.workspaceId=? AND m.userId=?`).get(workspaceId, userId) as (Omit<WorkspaceMember, "projectAccess" | "isOwner" | "viewIds"> & StoredViewPermissions) | null;
    if (!row) throw new HTTPException(404, { message: "Member not found" });
    const isOwner = !!db.query("SELECT 1 FROM workspaces WHERE id=? AND ownerId=?").get(workspaceId, userId);
    return { ...row, ...readViewPermissions(db, workspaceId, row), isOwner, projectAccess: grants(workspaceId, userId) };
  }
  function validateGrants(workspaceId: string, rows: WorkspaceProjectAccess[]) {
    for (const row of rows) if (!db.query("SELECT 1 FROM projects WHERE id=? AND workspaceId=?").get(row.projectId, workspaceId))
      throw new HTTPException(400, { message: "Unknown workspace project" });
  }
  function saveGrants(workspaceId: string, userId: string, rows: WorkspaceProjectAccess[]) {
    validateGrants(workspaceId, rows);
    db.query("DELETE FROM workspace_project_access WHERE workspaceId=? AND userId=?").run(workspaceId, userId);
    for (const row of rows) db.query("INSERT INTO workspace_project_access VALUES (?,?,?,?)").run(workspaceId, userId, row.projectId, row.access);
  }
  function invitation(row: InvitationRow): WorkspaceInvitation {
    return { id: row.id, email: row.email, defaultAccess: row.defaultAccess, createdAt: row.createdAt, projectAccess: JSON.parse(row.projectAccess), ...readViewPermissions(db, row.workspaceId, row) };
  }
  // Invitations are applied only against server-verified current profile email.
  // OIDC must refresh this assertion after verified login; local accounts are
  // created by the system administrator, not by a self-asserted signup form.
  function acceptInvitations(user: User) {
    if (!db.query("SELECT 1 FROM verified_account_emails WHERE userId=? AND email=?").get(user.id, user.email)) return;
    db.transaction(() => {
      const rows = db.query("SELECT * FROM workspace_invitations WHERE email=?").all(user.email) as InvitationRow[];
      for (const row of rows) {
        // Existing membership changes use PATCH, never a surprise invitation escalation.
        const inserted = db.query("INSERT OR IGNORE INTO workspace_members (workspaceId,userId,role,defaultAccess) VALUES (?,?,'member',?)")
          .run(row.workspaceId, user.id, row.defaultAccess);
        if (inserted.changes) {
          saveGrants(row.workspaceId, user.id, JSON.parse(row.projectAccess));
          // Deleted or newly private selections never block login or grant access.
          saveMemberViewPermissions(db, row.workspaceId, user.id, readViewPermissions(db, row.workspaceId, row));
        }
        db.query("DELETE FROM workspace_invitations WHERE id=?").run(row.id);
      }
    }).immediate();
  }
  function settings() {
    const row = db.query("SELECT allowUserWorkspaceCreation FROM workspace_settings WHERE id=1").get() as { allowUserWorkspaceCreation: number };
    return { allowUserWorkspaceCreation: !!row.allowUserWorkspaceCreation };
  }
  function list(user: User, all = false) {
    return (db.query("SELECT * FROM workspaces ORDER BY createdAt,id").all() as WorkspaceRow[]).map((row) => serialize(row, user))
      .filter((row) => all || row.visibility === "public" || row.role !== null || row.canManage);
  }
  function retainAdministrator(workspaceId: string, userId: string, nextRole?: string) {
    const old = db.query("SELECT role FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, userId) as { role: string } | null;
    if (!old) throw new HTTPException(404, { message: "Member not found" });
    if (old.role === "admin" && nextRole !== "admin" && !db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId!=? AND role='admin'").get(workspaceId, userId))
      throw new HTTPException(409, { message: "Workspace must retain an administrator" });
  }
  function register(app: Hono<AppEnv>) {
    app.get("/api/workspaces", (c) => c.json({ workspaces: list(c.get("user")), ...settings() }));
    app.post("/api/workspaces", async (c) => {
      if (c.get("user").role !== "admin" && !settings().allowUserWorkspaceCreation) throw new HTTPException(403, { message: "Workspace creation requires a system administrator" });
      const input = z.object({ name, slug: workspaceSlugField, visibility }).strict().parse(await c.req.json().catch(() => null));
      db.transaction(() => {
        const id = crypto.randomUUID();
        db.query("INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES (?,?,?,?,?)").run(id, input.slug, input.name, input.visibility, new Date().toISOString());
        db.query("INSERT INTO workspace_members (workspaceId,userId,role,defaultAccess) VALUES (?,?,'admin','full')").run(id, c.get("user").id);
      }).immediate();
      return c.json({ workspace: get(input.slug, c.get("user")) });
    });
    app.get("/api/workspaces/:slug", (c) => c.json({ workspace: get(c.req.param("slug"), c.get("user")) }));
    app.patch("/api/workspaces/:slug", async (c) => {
      const input = z.object({ name: name.optional(), visibility: visibility.optional(), ownerId: z.string().min(1).max(100).nullable().optional() }).strict()
        .refine((v) => Object.keys(v).length > 0).parse(await c.req.json().catch(() => null));
      const workspace = db.transaction(() => {
        const user = actor(c.get("user"));
        const w = get(c.req.param("slug"), user, true);
        if (!w.canAdminister) throw new HTTPException(403, { message: "Only administrators can change workspace details or ownership" });
        if (input.ownerId != null && !db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(w.id, input.ownerId))
          throw new HTTPException(400, { message: "Owner must be a workspace member" });
        db.query("UPDATE workspaces SET name=?,visibility=?,ownerId=? WHERE id=?")
          .run(input.name ?? w.name, input.visibility ?? w.visibility, input.ownerId === undefined ? w.ownerId : input.ownerId, w.id);
        return get(w.slug, user);
      }).immediate();
      return c.json({ workspace });
    });
    app.get("/api/workspaces/:slug/members", (c) => {
      const w = get(c.req.param("slug"), c.get("user"), true);
      const members = (db.query("SELECT userId FROM workspace_members WHERE workspaceId=? ORDER BY userId").all(w.id) as { userId: string }[])
        .map((row) => member(w.id, row.userId));
      const invitations = (db.query("SELECT * FROM workspace_invitations WHERE workspaceId=? ORDER BY createdAt,id").all(w.id) as InvitationRow[]).map(invitation);
      return c.json({ members, invitations, views: sharedViewChoices(db, w.id) });
    });
    app.post("/api/workspaces/:slug/invitations", async (c) => {
      get(c.req.param("slug"), c.get("user"), true);
      const input = permissions.extend({ email: z.email().max(254).transform((v) => v.toLowerCase()) }).strict().refine(completeViewPermissions, { message: "Supply view scope, permission, and selected IDs together; all views requires no selected IDs" }).parse(await c.req.json().catch(() => null));
      const result = db.transaction(() => {
        const w = get(c.req.param("slug"), actor(c.get("user")), true);
        validateGrants(w.id, input.projectAccess);
        const existing = db.query("SELECT * FROM workspace_invitations WHERE workspaceId=? AND email=?").get(w.id, input.email) as InvitationRow | null;
        const viewPermissions = input.viewScope === undefined ? existing ? readViewPermissions(db, w.id, existing) : defaultViewPermissions : input as ViewPermissions;
        validateViewPermissions(db, w.id, viewPermissions);
        if (db.query("SELECT 1 FROM workspace_members m JOIN users u ON u.id=m.userId WHERE m.workspaceId=? AND u.email=?").get(w.id, input.email))
          throw new HTTPException(409, { message: "User is already a member" });
        const row = db.query(`INSERT INTO workspace_invitations (id,workspaceId,email,defaultAccess,projectAccess,createdAt,viewScope,viewPermission,viewIds) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(workspaceId,email) DO UPDATE SET defaultAccess=excluded.defaultAccess,projectAccess=excluded.projectAccess,
            viewScope=excluded.viewScope,viewPermission=excluded.viewPermission,viewIds=excluded.viewIds RETURNING *`)
          .get(crypto.randomUUID(), w.id, input.email, input.defaultAccess, JSON.stringify(input.projectAccess), new Date().toISOString(),
            viewPermissions.viewScope, viewPermissions.viewPermission, JSON.stringify(viewPermissions.viewIds)) as InvitationRow;
        return invitation(row);
      }).immediate();
      return c.json({ invitation: result });
    });
    app.patch("/api/workspaces/:slug/members/:userId", async (c) => {
      const input = permissions.extend({ role: z.enum(["admin", "member"]).optional() }).strict().refine(completeViewPermissions, { message: "Supply view scope, permission, and selected IDs together; all views requires no selected IDs" }).parse(await c.req.json().catch(() => null));
      const result = db.transaction(() => {
        const w = get(c.req.param("slug"), actor(c.get("user")), true), userId = c.req.param("userId");
        const previous = member(w.id, userId);
        requireMemberManagement(w, userId, previous.role, input.role);
        retainAdministrator(w.id, userId, input.role ?? previous.role);
        saveGrants(w.id, userId, input.projectAccess);
        if (input.viewScope !== undefined) saveMemberViewPermissions(db, w.id, userId, input as ViewPermissions);
        db.query("UPDATE workspace_members SET role=?,defaultAccess=? WHERE workspaceId=? AND userId=?")
          .run(input.role ?? previous.role, input.defaultAccess, w.id, userId);
        return member(w.id, userId);
      }).immediate();
      return c.json({ member: result });
    });
    app.delete("/api/workspaces/:slug/members/:userId", (c) => {
      db.transaction(() => {
        const w = get(c.req.param("slug"), actor(c.get("user")), true), userId = c.req.param("userId");
        requireMemberManagement(w, userId, member(w.id, userId).role, undefined, true);
        retainAdministrator(w.id, userId);
        db.query("DELETE FROM workspace_members WHERE workspaceId=? AND userId=?").run(w.id, userId);
      }).immediate();
      return c.json({ ok: true });
    });
    app.delete("/api/workspaces/:slug/invitations/:id", (c) => {
      const w = get(c.req.param("slug"), c.get("user"), true);
      if (!db.query("DELETE FROM workspace_invitations WHERE workspaceId=? AND id=?").run(w.id, c.req.param("id")).changes)
        throw new HTTPException(404, { message: "Invitation not found" });
      return c.json({ ok: true });
    });
    const requireAdmin = (user: User) => { if (user.role !== "admin") throw new HTTPException(403, { message: "System administrator required" }); };
    app.get("/api/admin/workspace-settings", (c) => { requireAdmin(c.get("user")); return c.json(settings()); });
    app.patch("/api/admin/workspace-settings", async (c) => {
      requireAdmin(c.get("user"));
      const input = z.object({ allowUserWorkspaceCreation: z.boolean() }).strict().parse(await c.req.json().catch(() => null));
      db.query("UPDATE workspace_settings SET allowUserWorkspaceCreation=? WHERE id=1").run(Number(input.allowUserWorkspaceCreation));
      return c.json(settings());
    });
    app.get("/api/admin/workspaces", (c) => { requireAdmin(c.get("user")); return c.json({ workspaces: list(c.get("user"), true) }); });
  }
  return { get, register, acceptInvitations };
}
