import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "./api-access";
import type { Project, ProjectAccessRequest, ProjectAccessRequestStatus, User } from "../shared/types";
import type { projectAccess } from "./project-access";
import { recordProjectNotifications, settleRequestNotifications } from "./notifications";

type Access = ReturnType<typeof projectAccess>;
type RequestRow = { id: number; projectId: string; userId: string; message: string; status: ProjectAccessRequestStatus;
  createdAt: string; decidedById: string | null; decidedAt: string | null };
const fail = (status: 400 | 403 | 404 | 409, message: string): never => { throw new HTTPException(status, { message }); };
const requestIdField = z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).refine(Number.isSafeInteger);
const userIdField = z.string().min(1).max(100);
export const ACCESS_REQUEST_MESSAGE_MAX = 1000;

/**
 * Project owners and editors, and members' requests for edit access.
 *
 * The owner, and the workspace's owners and administrators, decide requests, add
 * and remove editors and transfer ownership; an owner who doesn't manage the
 * workspace can only give a role to members who can already see the project, so
 * an administrator's None override is never undone by an owner. Approving makes
 * the requester an editor. Every change is rechecked inside its transaction
 * against the caller's current account, after the request body was read.
 */
export function registerProjectRoles(app: Hono<AppEnv>, deps: {
  db: Database;
  access: Access;
  json: (c: any) => Promise<unknown>;
  project: (slug: string, user: User) => Project;
  /** The caller's account as it is now, keeping the request's workspace scope. */
  current: (user: User) => User;
}) {
  const { db, access, json, project, current } = deps;
  const now = () => new Date().toISOString();
  const person = (id: string | null) => id === null ? null
    : db.query("SELECT id,name FROM users WHERE id=?").get(id) as { id: string; name: string } | null;
  const requestRow = (projectId: string, id: number) =>
    db.query("SELECT * FROM project_access_requests WHERE id=? AND projectId=?").get(id, projectId) as RequestRow | null;
  const serializeRequest = (row: RequestRow): ProjectAccessRequest => ({
    id: String(row.id), projectId: row.projectId, user: person(row.userId) ?? { id: row.userId, name: "Unknown person" },
    message: row.message, status: row.status, createdAt: row.createdAt, decidedBy: person(row.decidedById), decidedAt: row.decidedAt,
  });
  /** The project's owner decides its requests; without an owner, its workspace's managers do. */
  function approvers(p: Project): string[] {
    if (p.ownerId && access.isMember(p.workspaceId, p.ownerId)) return [p.ownerId];
    return (db.query(`SELECT wm.userId FROM workspace_members wm JOIN users u ON u.id=wm.userId
      WHERE wm.workspaceId=? AND (wm.role='admin' OR u.role='admin'
        OR EXISTS(SELECT 1 FROM workspaces w WHERE w.id=wm.workspaceId AND w.ownerId=wm.userId))
      ORDER BY wm.userId`).all(p.workspaceId) as { userId: string }[]).map((row) => row.userId);
  }
  /** Whether a member could see the project before getting a role in it. */
  function canSee(p: Project, userId: string) {
    const target = db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(userId) as User | null;
    return !!target && access.canRead(p.id, { ...target, workspaceId: p.workspaceId });
  }
  function requireRoleTarget(p: Project, userId: string, actor: User) {
    if (!access.isMember(p.workspaceId, userId)) fail(400, "Only members of the workspace can have a role in its projects");
    if (!access.canManageWorkspace(actor) && !canSee(p, userId))
      fail(403, "This person can't see the project. Ask a workspace owner or administrator to give them access");
  }
  /** Close the person's pending request, for example when they got a role another way. */
  function settlePending(projectId: string, userId: string, status: Exclude<ProjectAccessRequestStatus, "pending">, actorId: string, time: string) {
    const row = db.query(`UPDATE project_access_requests SET status=?,decidedById=?,decidedAt=?
      WHERE projectId=? AND userId=? AND status='pending' RETURNING id`).get(status, actorId, time, projectId, userId) as { id: number } | null;
    if (row) settleRequestNotifications(db, row.id, time);
    return row?.id ?? null;
  }
  function addEditor(p: Project, userId: string, actor: User, time: string) {
    requireRoleTarget(p, userId, actor);
    if (p.ownerId === userId) fail(409, "The owner already manages this project");
    const added = db.query("INSERT OR IGNORE INTO project_editors (projectId,userId,addedById,addedAt) VALUES (?,?,?,?)")
      .run(p.id, userId, actor.id, time).changes > 0;
    return { added, requestId: settlePending(p.id, userId, "approved", actor.id, time) };
  }
  function requireCanRequest(p: Project, user: User) {
    if (p.archivedAt) fail(409, "Project is archived");
    if (!access.isMember(p.workspaceId, user.id)) fail(403, "Only members of the workspace can ask for edit access");
    if (access.role(p, user.id)) fail(409, "You already have edit access to this project");
    if (access.canManageEditors(p, user)) fail(409, "You can make yourself an editor in Project settings");
  }
  /** Check the caller before reading a body, then again in the transaction. */
  const managed = (slug: string, user: User) => {
    const p = project(slug, user);
    access.requireManageEditors(p, user);
    return p;
  };
  /** The project after a change, or null when the change took the caller's own access away. */
  const afterwards = (slug: string, user: User) => {
    try { return project(slug, user); }
    catch (error) { if (error instanceof HTTPException && error.status === 404) return null; throw error; }
  };

  app.get("/api/projects/:slug/access-requests", (c) => {
    const p = managed(c.req.param("slug"), c.get("user"));
    const rows = db.query("SELECT * FROM project_access_requests WHERE projectId=? AND status='pending' ORDER BY createdAt,id").all(p.id) as RequestRow[];
    return c.json({ requests: rows.map(serializeRequest) });
  });
  app.post("/api/projects/:slug/access-requests", async (c) => {
    const slug = c.req.param("slug"), user = c.get("user");
    requireCanRequest(project(slug, user), user);
    const input = z.object({ message: z.string().trim().max(ACCESS_REQUEST_MESSAGE_MAX).default("") }).strict().parse(await json(c));
    const id = db.transaction(() => {
      const actor = current(user);
      const p = project(slug, actor);
      requireCanRequest(p, actor);
      if (access.pendingRequest(p.id, actor.id)) fail(409, "You already asked for edit access to this project");
      const time = now();
      const { id } = db.query(`INSERT INTO project_access_requests (projectId,userId,message,status,createdAt)
        VALUES (?,?,?,'pending',?) RETURNING id`).get(p.id, actor.id, input.message, time) as { id: number };
      recordProjectNotifications(db, { userIds: approvers(p), projectId: p.id, requestId: id, kind: "access_requested", actorId: actor.id, createdAt: time });
      return id;
    }).immediate();
    const p = project(slug, user);
    return c.json({ request: serializeRequest(requestRow(p.id, id)!), project: p });
  });
  app.delete("/api/projects/:slug/access-requests/:id", (c) => {
    const slug = c.req.param("slug"), user = c.get("user");
    const id = requestIdField.safeParse(c.req.param("id"));
    if (!id.success) return fail(404, "Request not found");
    db.transaction(() => {
      const p = project(slug, current(user));
      const row = requestRow(p.id, id.data);
      // Other people's requests are never revealed to the requester's peers.
      if (!row || row.userId !== user.id) return fail(404, "Request not found");
      if (row.status !== "pending") fail(409, "This request was already answered");
      settlePending(p.id, user.id, "withdrawn", user.id, now());
    }).immediate();
    return c.json({ project: project(slug, user) });
  });
  for (const decision of ["approve", "decline"] as const) {
    app.post(`/api/projects/:slug/access-requests/:id/${decision}`, (c) => {
      const slug = c.req.param("slug"), user = c.get("user");
      const id = requestIdField.safeParse(c.req.param("id"));
      if (!id.success) return fail(404, "Request not found");
      managed(slug, user);
      db.transaction(() => {
        const actor = current(user);
        const p = managed(slug, actor);
        const row = requestRow(p.id, id.data) ?? fail(404, "Request not found");
        if (row.status === "withdrawn") fail(409, "This request was withdrawn");
        if (row.status !== "pending") fail(409, "This request was already answered");
        const time = now();
        if (decision === "approve") addEditor(p, row.userId, actor, time);
        else settlePending(p.id, row.userId, "declined", actor.id, time);
        recordProjectNotifications(db, { userIds: [row.userId], projectId: p.id, requestId: row.id,
          kind: decision === "approve" ? "access_approved" : "access_declined", actorId: actor.id, createdAt: time });
      }).immediate();
      const p = project(slug, user);
      return c.json({ request: serializeRequest(requestRow(p.id, id.data)!), project: p });
    });
  }
  app.put("/api/projects/:slug/editors/:userId", (c) => {
    const slug = c.req.param("slug"), user = c.get("user");
    const target = userIdField.parse(c.req.param("userId"));
    managed(slug, user);
    db.transaction(() => {
      const actor = current(user);
      const p = managed(slug, actor);
      const time = now();
      const { added, requestId } = addEditor(p, target, actor, time);
      if (added) recordProjectNotifications(db, { userIds: [target], projectId: p.id, requestId,
        kind: requestId === null ? "editor_added" : "access_approved", actorId: actor.id, createdAt: time });
    }).immediate();
    return c.json({ project: project(slug, user) });
  });
  app.delete("/api/projects/:slug/editors/:userId", (c) => {
    const slug = c.req.param("slug"), user = c.get("user");
    const target = userIdField.parse(c.req.param("userId"));
    db.transaction(() => {
      const actor = current(user);
      const p = project(slug, actor);
      // Editors may step down themselves; removing someone else is a manager's call.
      if (target !== actor.id) access.requireManageEditors(p, actor);
      if (!db.query("DELETE FROM project_editors WHERE projectId=? AND userId=?").run(p.id, target).changes)
        fail(404, "This person is not an editor of the project");
    }).immediate();
    return c.json({ project: afterwards(slug, user) });
  });
  app.put("/api/projects/:slug/owner", async (c) => {
    const slug = c.req.param("slug"), user = c.get("user");
    managed(slug, user);
    const input = z.object({ userId: userIdField.nullable(), keepPreviousOwnerAsEditor: z.boolean().default(false) }).strict().parse(await json(c));
    db.transaction(() => {
      const actor = current(user);
      const p = managed(slug, actor);
      if (input.userId === p.ownerId) return;
      if (input.userId === null) {
        if (!access.canManageWorkspace(actor)) fail(403, "Only workspace owners and administrators can leave a project without an owner");
      } else requireRoleTarget(p, input.userId, actor);
      const time = now();
      db.query("UPDATE projects SET ownerId=?,revision=revision+1 WHERE id=?").run(input.userId, p.id);
      if (input.userId !== null) {
        db.query("DELETE FROM project_editors WHERE projectId=? AND userId=?").run(p.id, input.userId);
        settlePending(p.id, input.userId, "approved", actor.id, time);
        recordProjectNotifications(db, { userIds: [input.userId], projectId: p.id, kind: "owner_assigned", actorId: actor.id, createdAt: time });
      }
      if (p.ownerId !== null && input.keepPreviousOwnerAsEditor && access.isMember(p.workspaceId, p.ownerId))
        db.query("INSERT OR IGNORE INTO project_editors (projectId,userId,addedById,addedAt) VALUES (?,?,?,?)").run(p.id, p.ownerId, actor.id, time);
    }).immediate();
    return c.json({ project: afterwards(slug, user) });
  });
}
