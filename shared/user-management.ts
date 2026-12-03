import type { Role, User, WorkspacePermissions, WorkspaceProjectAccess } from "./types";
import type { ViewPermissions, ViewSummary } from "./views";
export interface AccessView { id: string; name: string; kind: ViewSummary["kind"]; workspaceId: string }

export interface AccessProject { id: string; slug: string; name: string; archivedAt: string | null }
export interface AccessWorkspace { id: string; slug: string; name: string; projects: AccessProject[]; views?: AccessView[] }
export interface UserMembership extends ViewPermissions {
  workspaceId: string;
  isOwner: boolean;
  role: Role;
  defaultAccess: WorkspacePermissions;
  projectAccess: WorkspaceProjectAccess[];
}
export interface UserAccessProfile { user: User; memberships: UserMembership[] }
export interface BulkMemberChange extends Partial<ViewPermissions> {
  userIds: string[];
  action: "add" | "update" | "remove";
  role?: Role;
  defaultAccess?: WorkspacePermissions;
  /** Patch only named projects; null removes an override and restores inheritance. */
  projectAccess?: { projectId: string; access: WorkspacePermissions | null }[];
}
export interface AdminBulkMemberChange extends BulkMemberChange { workspaceIds: string[] }
