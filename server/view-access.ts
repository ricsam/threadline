import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import type { User } from "../shared/types";
import type { ViewPermissions, ViewSummary } from "../shared/views";
import { workspaceIdFor } from "./project-access";

export type ViewRow = Omit<ViewSummary, "access" | "canManage"> & { config: string; legacyCanvasUserId: string | null };
const fail = (status: 403 | 404, message: string): never => { throw new HTTPException(status, { message }); };

/** Never cache these checks across await, or trust a request's membership/role. */
export function viewAccess(db: Database) {
  function member(user: User) {
    const row = db.query(`SELECT m.role,m.viewScope,m.viewPermission,m.viewIds,w.ownerId,u.role AS systemRole
      FROM workspace_members m JOIN workspaces w ON w.id=m.workspaceId JOIN users u ON u.id=m.userId
      WHERE m.workspaceId=? AND m.userId=?`).get(workspaceIdFor(user), user.id) as
      (Omit<ViewPermissions, "viewIds"> & { viewIds: string; role: string; systemRole: User["role"]; ownerId: string | null }) | null;
    if (!row) return fail(404, "Workspace not found");
    // Content serializers/automation share this request actor. Refresh its
    // system role too, so a demotion during JSON parsing cannot retain issue ACL
    // bypasses even when the actor still owns (and can edit) the view.
    user.role = row.systemRole;
    return row;
  }
  function manager(user: User) {
    const m = member(user);
    return m.role === "admin" || m.systemRole === "admin" || m.ownerId === user.id;
  }
  function canCreateShared(user: User) {
    const m = member(user);
    return manager(user) || m.viewScope === "all" && m.viewPermission === "write";
  }
  function requireCreate(user: User, visibility: ViewSummary["visibility"]) {
    member(user);
    if (visibility === "workspace" && !canCreateShared(user)) fail(403, "Shared view creation permission required");
  }
  function summary(row: ViewRow, user: User): ViewSummary | null {
    const m = member(user);
    // Private ownership has no workspace or site administrator exception.
    if (row.workspaceId !== workspaceIdFor(user) || row.visibility === "private" && row.ownerId !== user.id) return null;
    const canManage = row.ownerId === user.id || row.visibility === "workspace" && manager(user);
    if (!canManage && m.viewScope !== "all" && !(JSON.parse(m.viewIds) as string[]).includes(row.id)) return null;
    const { config, legacyCanvasUserId, ...metadata } = row;
    return { ...metadata, access: canManage ? "write" : m.viewPermission, canManage };
  }
  function requireView(id: string, user: User, permission: "read" | "write" | "manage" = "read", kind?: ViewSummary["kind"]) {
    member(user);
    const row = db.query("SELECT * FROM views WHERE id=? AND workspaceId=?").get(id, workspaceIdFor(user)) as ViewRow | null;
    const view = row && summary(row, user);
    if (!row || !view || kind && row.kind !== kind) return fail(404, "View not found");
    if (permission === "write" && view.access !== "write" || permission === "manage" && !view.canManage)
      return fail(403, permission === "manage" ? "View management permission required" : "View write permission required");
    return row;
  }
  function create(user: User, input: { name: string; kind: ViewSummary["kind"]; visibility: ViewSummary["visibility"]; config: object; revision?: number; legacyCanvas?: boolean }) {
    requireCreate(user, input.visibility);
    const time = new Date().toISOString(), id = crypto.randomUUID();
    db.query(`INSERT INTO views (id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt,legacyCanvasUserId)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, workspaceIdFor(user), input.name, input.kind, input.visibility, user.id,
      JSON.stringify(input.config), input.revision ?? (input.kind === "canvas" ? 0 : 1), time, time, input.legacyCanvas ? user.id : null);
    return requireView(id, user);
  }
  return { member, manager, canCreateShared, requireCreate, summary, requireView, create };
}
