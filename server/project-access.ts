import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import type { Project, ProjectRole, User, WorkspacePermissions } from "../shared/types";
import { canCreateIssues, canReadAllIssues } from "../shared/access";
type IssueAccessRow = { projectId: string | null; authorId: string | null; isDraft?: number | boolean; state?: string };
type ProjectRow = Pick<Project, "id" | "workspaceId" | "archivedAt"> & { ownerId: string | null };

export const workspaceIdFor = (user: User) => user.workspaceId ?? "default";
// A project's owner and editors have Full access to it, whatever their default or
// override says; leaving the workspace ends both roles (a database trigger).
const memberProjectRole = `(p.ownerId=wm.userId OR EXISTS(SELECT 1 FROM project_editors pe
  WHERE pe.projectId=p.id AND pe.userId=wm.userId))`;
// An explicit project grant replaces (rather than maximizes) default access.
const memberProjectAccess = `(CASE WHEN ${memberProjectRole} THEN 'full' ELSE COALESCE((SELECT pa.access FROM workspace_project_access pa
  WHERE pa.workspaceId=p.workspaceId AND pa.userId=wm.userId AND pa.projectId=p.id),
  wm.defaultAccess) END)`;
const memberIsManager = `(wm.role='admin' OR EXISTS(SELECT 1 FROM workspaces w
  WHERE w.id=wm.workspaceId AND w.ownerId=wm.userId))`;
const readableProjectSql = `(?='admin' OR EXISTS (
  SELECT 1 FROM workspace_members wm WHERE wm.workspaceId=p.workspaceId AND wm.userId=?
  AND (${memberIsManager} OR ${memberProjectAccess} != 'none')
))`;
export const visibleProjectSql = `(p.workspaceId=? AND ${readableProjectSql})`;
/** The same rule in each project's own workspace, for cross-workspace reads such as notifications. */
export const visibleProjectInAnyWorkspaceSql = readableProjectSql;
// Personal draft privacy deliberately has no system/workspace-admin exception.
const issueMemberAccess = `(CASE WHEN i.projectId IS NULL THEN wm.defaultAccess ELSE
  (SELECT ${memberProjectAccess} FROM projects p WHERE p.id=i.projectId AND p.workspaceId=i.workspaceId) END)`;
const readableIssueSql = `(i.isDraft=0 OR i.authorId=?) AND
  (?='admin' OR EXISTS(SELECT 1 FROM workspace_members wm WHERE wm.workspaceId=i.workspaceId AND wm.userId=?
    AND (${memberIsManager} OR ${issueMemberAccess} IN ('read','read+create-issue','full')
      OR (i.authorId=? AND ${issueMemberAccess} != 'none'))))`;
export const visibleIssueSql = `(i.workspaceId=? AND ${readableIssueSql})`;
/** The same rule in each issue's own workspace, for cross-workspace reads such as notifications. */
export const visibleIssueInAnyWorkspaceSql = `(${readableIssueSql})`;
export const accessParams = (user: User) => [workspaceIdFor(user), user.role, user.id] as const;
export const anyWorkspaceProjectAccessParams = (user: Pick<User, "id" | "role">) => [user.role, user.id] as const;
export const issueAccessParams = (user: User) => [workspaceIdFor(user), user.id, user.role, user.id, user.id] as const;
export const anyWorkspaceIssueAccessParams = (user: Pick<User, "id" | "role">) => [user.id, user.role, user.id, user.id] as const;

export function projectAccess(db: Database) {
  function level(projectId: string | null, user: User): WorkspacePermissions {
    const workspaceId = workspaceIdFor(user);
    if (projectId !== null && !db.query("SELECT 1 FROM projects WHERE id=? AND workspaceId=?").get(projectId, workspaceId)) return "none";
    if (user.role === "admin") return "full";
    const member = db.query("SELECT role,defaultAccess FROM workspace_members WHERE workspaceId=? AND userId=?")
      .get(workspaceId, user.id) as { role: string; defaultAccess: WorkspacePermissions } | null;
    if (!member) return "none";
    if (member.role === "admin" || db.query("SELECT 1 FROM workspaces WHERE id=? AND ownerId=?").get(workspaceId, user.id)) return "full";
    if (projectId === null) return member.defaultAccess;
    const result = db.query(`SELECT ${memberProjectAccess} AS access FROM projects p
      JOIN workspace_members wm ON wm.workspaceId=p.workspaceId AND wm.userId=? WHERE p.id=? AND p.workspaceId=?`)
      .get(user.id, projectId, workspaceId) as { access: WorkspacePermissions } | null;
    return result?.access ?? "none";
  }
  const canRead = (projectId: string | null, user: User) => level(projectId, user) !== "none";
  function requireRead(projectId: string | null, user: User, resource = "Project") {
    if (!canRead(projectId, user)) throw new HTTPException(404, { message: `${resource} not found` });
  }
  function requireWrite(projectId: string | null, user: User, resource = "Project") {
    requireRead(projectId, user, resource);
    if (level(projectId, user) !== "full") throw new HTTPException(403, { message: "Full permissions required" });
  }
  function canManageWorkspace(user: User) {
    return user.role === "admin" || !!db.query(`SELECT 1 FROM workspace_members wm
      WHERE wm.workspaceId=? AND wm.userId=? AND ${memberIsManager}`)
      .get(workspaceIdFor(user), user.id);
  }
  const isMember = (workspaceId: string, userId: string) =>
    !!db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, userId);
  /** The person's role in the project. Roles belong to current members only. */
  function role(project: ProjectRow, userId: string): ProjectRole | null {
    if (!isMember(project.workspaceId, userId)) return null;
    if (project.ownerId === userId) return "owner";
    return db.query("SELECT 1 FROM project_editors WHERE projectId=? AND userId=?").get(project.id, userId) ? "editor" : null;
  }
  const canReadIssue = (row: IssueAccessRow, user: User) => {
    if ((row.isDraft || row.state === 'draft') && row.authorId !== user.id) return false;
    const access = level(row.projectId, user);
    return access !== 'none' && (canReadAllIssues(access) || row.authorId === user.id);
  };
  const canWriteIssue = (row: IssueAccessRow, user: User) => canReadIssue(row, user)
    && (level(row.projectId, user) === 'full' || row.authorId === user.id);
  const requireIssueRead = (row: IssueAccessRow, user: User) => {
    if (!canReadIssue(row, user)) throw new HTTPException(404, { message: 'Issue not found' });
  };
  const requireIssueWrite = (row: IssueAccessRow, user: User) => {
    requireIssueRead(row, user);
    if (!canWriteIssue(row, user)) throw new HTTPException(403, { message: 'Issue edit permission required' });
  };
  // The project's owner and editors manage its shared board; workspace roles do not
  // bypass this, but workspace owners and administrators can make themselves editors.
  const canManageLanes = (project: ProjectRow, user: User) =>
    !project.archivedAt && role(project, user.id) !== null && level(project.id, user) === 'full';
  /** Decide edit-access requests, add and remove editors, transfer ownership. */
  const canManageEditors = (project: ProjectRow, user: User) =>
    level(project.id, user) !== 'none' && (role(project, user.id) === 'owner' || canManageWorkspace(user));
  function pendingRequest(projectId: string, userId: string) {
    return db.query("SELECT id,createdAt FROM project_access_requests WHERE projectId=? AND userId=? AND status='pending'")
      .get(projectId, userId) as { id: number; createdAt: string } | null;
  }
  /** Members who can see an active project they hold no role in, and cannot grant one themselves. */
  const canRequestEdit = (project: ProjectRow, user: User, known?: { level: WorkspacePermissions; role: ProjectRole | null; managesEditors: boolean }) => {
    const facts = known ?? { level: level(project.id, user), role: role(project, user.id), managesEditors: canManageEditors(project, user) };
    return !project.archivedAt && facts.level !== 'none' && isMember(project.workspaceId, user.id) && facts.role === null && !facts.managesEditors;
  };
  return {
    level, canRead, requireRead, requireWrite, canManageWorkspace, isMember, role,
    canReadIssue, canWriteIssue, requireIssueRead, requireIssueWrite, canManageLanes, canManageEditors, canRequestEdit,
    pendingRequest,
    requireCreate(projectId: string | null, user: User, resource = 'Project') {
      requireRead(projectId, user, resource);
      if (!canCreateIssues(level(projectId, user))) throw new HTTPException(403, { message: 'Create-issue permission required' });
    },
    requireManageLanes(project: ProjectRow, user: User) {
      requireRead(project.id, user);
      if (!canManageLanes(project, user)) throw new HTTPException(403, { message: "Only the project's owner and editors can change its board" });
    },
    requireManageEditors(project: ProjectRow, user: User) {
      requireRead(project.id, user);
      if (!canManageEditors(project, user))
        throw new HTTPException(403, { message: "Only the project's owner and workspace owners and administrators can change its editors" });
    },
    canWriteAny(user: User) {
      if (canCreateIssues(level(null, user))) return true;
      if ((db.query("SELECT id FROM projects WHERE workspaceId=? AND archivedAt IS NULL").all(workspaceIdFor(user)) as { id: string }[])
        .some((p) => canCreateIssues(level(p.id, user)))) return true;
      return (db.query(`SELECT i.projectId,i.authorId,i.isDraft FROM issues i LEFT JOIN projects p ON p.id=i.projectId
        WHERE i.workspaceId=? AND i.authorId=? AND p.archivedAt IS NULL`).all(workspaceIdFor(user), user.id) as IssueAccessRow[])
        .some((row) => canWriteIssue(row, user));
    },
    serialize(project: Project, user: User): Project {
      const workspace = db.query("SELECT slug FROM workspaces WHERE id=?").get(project.workspaceId) as { slug: string };
      const effective = level(project.id, user);
      const person = (id: string | null) => id === null ? null
        : db.query("SELECT id,name FROM users WHERE id=?").get(id) as { id: string; name: string } | null;
      const editors = db.query(`SELECT u.id,u.name FROM project_editors pe JOIN users u ON u.id=pe.userId
        WHERE pe.projectId=? ORDER BY u.name COLLATE NOCASE,u.id`).all(project.id) as { id: string; name: string }[];
      const projectRole = role(project, user.id);
      const managesEditors = effective !== "none" && (projectRole === "owner" || canManageWorkspace(user));
      const request = pendingRequest(project.id, user.id);
      return {
        ...project, workspaceSlug: workspace.slug, access: effective === "none" ? null : effective,
        owner: person(project.ownerId), editors, projectRole,
        canManageLanes: !project.archivedAt && projectRole !== null && effective === "full", canManageEditors: managesEditors,
        canRequestEdit: canRequestEdit(project, user, { level: effective, role: projectRole, managesEditors }),
        editRequest: request ? { id: String(request.id), createdAt: request.createdAt } : null,
        pendingEditRequests: managesEditors ? (db.query("SELECT COUNT(*) AS count FROM project_access_requests WHERE projectId=? AND status='pending'")
          .get(project.id) as { count: number }).count : 0,
      };
    },
  };
}
