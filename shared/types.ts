import type { ViewPermissions } from "./views";
import type { IssueFilterGroup } from "./issue-filters";
export type { IssueFilter, IssueFilterField, IssueFilterGroup } from "./issue-filters";
import type { ExternalLink } from "./plugins";
import type { IssueBadge } from "./annotations";

export type Role = "admin" | "member";
/** Action permissions, distinct from administrator/member roles and project scope. */
export type WorkspacePermission = "read" | "create-issue" | "full";
/** Serialized permission sets; full includes read, create, and collaborative writes. */
export type WorkspacePermissions = "none" | WorkspacePermission | "read+create-issue";
/** Compatibility name for the existing API's access fields. */
export type WorkspaceAccess = WorkspacePermissions;
export interface Workspace {
  id: string;
  slug: string;
  name: string;
  visibility: "public" | "hidden";
  role: Role | null;
  defaultAccess: WorkspaceAccess;
  /** Manage members, invitations, and project access (includes the assigned owner). */
  canManage: boolean;
  /** Existing administrators only: workspace details, ownership, and admin roles. */
  canAdminister: boolean;
  /** One assigned workspace member, independent of their Administrator/Member role. */
  ownerId: string | null;
}
export interface WorkspaceProjectAccess { projectId: string; access: WorkspaceAccess }
export interface WorkspaceMember extends ViewPermissions {
  /** System administrators retain implicit Full access regardless of membership. */
  systemRole?: Role;
  isOwner: boolean;
  userId: string;
  id: string;
  name: string;
  email: string;
  role: Role;
  defaultAccess: WorkspaceAccess;
  projectAccess: WorkspaceProjectAccess[];
}
export interface WorkspaceInvitation extends ViewPermissions {
  id: string;
  email: string;
  defaultAccess: WorkspaceAccess;
  projectAccess: WorkspaceProjectAccess[];
  createdAt: string;
}
export type Lane = string;
export type IssueCloseReason = "completed" | "not_planned" | "duplicate";
export type IssueState = "open" | "closed" | "draft";
export interface BoardLane {
  value: Lane;
  label: string;
}
export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
  /** Request-local scope, never a persisted account attribute. */
  workspaceId?: string;
  workspaceSlug?: string;
}
export interface Project {
  id: string;
  /** Optimistic concurrency token for project metadata and archive state. */
  revision: number;
  workspaceId: string;
  workspaceSlug: string;
  /** Effective workspace permission; inaccessible projects are omitted from API reads. */
  access: Exclude<WorkspaceAccess, "none"> | null;
  /** Immutable creator; existing projects are backfilled from their recorded owner. */
  creatorId: string | null;
  /**
   * The project's owner, a member of its workspace, or null when it has none. Owners
   * have Full access to the project, manage its board, decide edit-access requests,
   * add and remove editors and can hand ownership to another member.
   */
  ownerId: string | null;
  owner: ProjectPerson | null;
  /** Members the owner or a workspace manager made editors: Full access, and they manage the board. */
  editors: ProjectPerson[];
  /** Your role in this project, if any. */
  projectRole: ProjectRole | null;
  /** Owner or editor with Full access on an active project: may manage lanes, lane triggers and filter defaults. */
  canManageLanes: boolean;
  /** Owner, workspace owner or administrator: may decide edit-access requests, change editors and transfer ownership. */
  canManageEditors: boolean;
  /** You can see this active project but are not its owner, an editor or a manager: you may ask for edit access. */
  canRequestEdit: boolean;
  /** Your pending edit-access request, if any. */
  editRequest: { id: string; createdAt: string } | null;
  /** Pending edit-access requests, counted only for people who can decide them (0 for everyone else). */
  pendingEditRequests: number;
  slug: string;
  name: string;
  description: string;
  createdAt: string;
  /** Archived projects are hidden from navigation and read-only until restored. */
  archivedAt: string | null;
  archivedById: string | null;
  /** Latest updatedAt among issues in this project visible to the current user. */
  lastIssueUpdatedAt: string | null;
  issueCount: number;
  openCount: number;
}
export type ProjectRole = "owner" | "editor";
export interface ProjectPerson {
  id: string;
  name: string;
}
export type ProjectAccessRequestStatus = "pending" | "approved" | "declined" | "withdrawn";
/** A member's request for edit access to a project, decided by its owner or a workspace manager. */
export interface ProjectAccessRequest {
  id: string;
  projectId: string;
  /** Who asked. */
  user: ProjectPerson;
  /** Optional note from the requester, plain text. */
  message: string;
  status: ProjectAccessRequestStatus;
  createdAt: string;
  decidedBy: ProjectPerson | null;
  decidedAt: string | null;
}
export interface BoardCard {
  issueId: string;
  lane: Lane;
}
export interface DependencyProgress {
  total: number;
  closed: number;
}
export interface PersonalBoard extends SavedBoard { userId: string }
export interface WorkspaceBoard extends SavedBoard {}
/** Ordered, non-recursive actions executed only on explicit lane entry. */
export type BoardLaneAction =
  | { type: "close" | "reopen" }
  | { type: "addTags" | "removeTags"; tags: string[] }
  | { type: "comment"; body: string }
  | { type: "moveRelated"; relation: "children" | "parents" | "both"; transitive: boolean; scope: "current" | "project" | "both"; projectLane?: string }
  | { type: "moveToProject"; lane: string };
/** One-way project-board pull. Keys are project lane values, values are saved lane values. */
export interface BoardProjectSync { projectId: string; laneMapping: Record<string, string> }
/** Why an issue entering a mirrored saved-board lane kept its project-board placement. */
export type BoardProjectMoveSkip = "notMapped" | "draft" | "permission" | "archived" | "laneUnavailable";
/** Best-effort project-board move of an issue entering a mirrored saved-board lane
 * (see mirroredLanes in board-project-sync.ts), reported by saved-board saves. */
export interface BoardProjectMove {
  issueId: string;
  /** Saved-board lane the issue entered. */
  lane: string;
  projectId: string | null;
  /** The issue's project lane mapped into `lane`; null when its project maps none. */
  projectLane: string | null;
  /** moved: now in projectLane; unchanged: already there; skipped: see reason. */
  result: "moved" | "unchanged" | "skipped";
  /** Previous project lane of a moved issue; null when it was not on the project board. */
  from?: string | null;
  reason?: BoardProjectMoveSkip;
}
/** Legacy single-source shape remains supported alongside ordered multi-project sources. */
export type BoardProjectSyncConfig = BoardProjectSync | BoardProjectSync[] | null;
export interface SavedBoard extends BoardSettings {
  projectSync?: BoardProjectSyncConfig;
  id: string;
  workspaceId: string;
  name: string;
  filters: IssueFilterGroup;
  search: string;
  collapsedLanes: string[];
  hiddenLanes: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface BoardSettings {
  /** Actions run in array order; automatic moves and sync never re-enter triggers. */
  laneTriggers?: Record<string, BoardLaneAction[]>;
  /** Project-only defaults; absent/null means application defaults. */
  defaultFilters?: IssueFilterGroup | null;
  lanes: Lane[];
  customLanes: BoardLane[];
  /** Display-only overrides for built-in and custom lanes; omitted when empty. */
  laneLabels?: Record<string, string>;
  /** Array order defines the saved card order within each lane. */
  cards: BoardCard[];
}
export type IssueReference = Pick<Issue, "id" | "number" | "title" | "state">;
/** One issue found by the global search, `GET /api/issues/search`. */
export interface IssueSearchResult extends IssueReference {
  closeReason: IssueCloseReason | null;
  projectId: string | null;
  updatedAt: string;
  /** Where the search words were found; null for the recently updated issues of an empty search. */
  match: { source: "number" | "title" | "body" } | { source: "comment"; commentId: string } | null;
  /** Plain-text excerpt of the matching body or comment, or the start of the body; may be empty. */
  snippet: string;
}
/** One permanently deleted issue, as `DELETE /api/issues/:id` and `POST /api/issues/delete` report it. */
export type DeletedIssue = Pick<Issue, "id" | "number" | "title">;
/** Compact relationship rows include effective permissions for selection actions. */
export type IssueRelationship = IssueReference & Pick<Issue, "access" | "projectId">;
export interface Issue {
  deadlineAt?: string | null;
  deadline?: import("./issue-deadlines").IssueDeadline | null;
  /** Stable internal key, not a display number or canonical URL segment. */
  id: string;
  /** Independent sequential number within the workspace. */
  number: number;
  workspaceId: string;
  workspaceSlug: string;
  access: "read" | "full";
  projectId: string | null;
  title: string;
  body: string;
  labels: string[];
  taggedUserIds: string[];
  /** Plugin links inherit the issue's current access; absent in older clients. */
  externalLinks?: ExternalLink[];
  /** The badges tools attached to the issue (its annotations of kind badge), by
   * source and key; absent from servers without annotations. Read every kind with
   * `GET /api/issues/:id/annotations` (see shared/annotations.ts). */
  badges?: IssueBadge[];
  authorId: string;
  /** Personal drafts are creator-only; published state derives from closedAt. */
  state: IssueState;
  closedAt: string | null;
  closedById: string | null;
  closeReason?: IssueCloseReason | null;
  duplicateOfId?: string | null;
  /** Upvotes minus downvotes; starts at 0 and may be negative. Anyone who may
   * edit the published issue can vote, as often as they like. Votes are not
   * edits: they never change updatedAt or history. */
  rank: number;
  /** Number of comments; absent from servers before 0.49.0. */
  commentCount?: number;
  createdAt: string;
  updatedAt: string;
}
/** Historical references are redacted at read time when their targets are no longer visible. */
export type HistoryIssueReference = { id: string; number: number; title: string } | { unavailable: true };
export type HistoryBoardPosition = {
  projectId: string;
  projectName: string;
  lane: string;
  laneLabel: string;
  /** Zero-based index within the complete lane, not a storage position. */
  index: number;
  previous: HistoryIssueReference | null;
  next: HistoryIssueReference | null;
} | { unavailable: true };
export type IssueHistoryChange =
  | { field: "body" | "state" | "project" | "boardLane" | "comment" | "closeReason" | "deadlineAt" | "effectiveDeadline"; before: string | null; after: string | null }
  | { field: "boardOrder"; before: HistoryBoardPosition | null; after: HistoryBoardPosition | null }
  | { field: "parent"; before: HistoryIssueReference | null; after: HistoryIssueReference | null }
  | { field: "subIssue"; before: HistoryIssueReference | null; after: HistoryIssueReference | null };
export interface IssueHistoryEntry {
  id: number;
  issueId: string;
  actorId: string;
  createdAt: string;
  action: "created" | "updated" | "commented" | "comment_edited" | "comment_deleted";
  changes: IssueHistoryChange[];
}
export interface Comment {
  id: string;
  issueId: string;
  authorId: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}
export interface Attachment {
  id: string;
  name: string;
  url: string;
  mime: string;
  size: number;
}
export interface AuthStatus {
  setupRequired: boolean;
  user: User | null;
  oidc: { enabled: boolean; name: string };
}
export interface OidcSettings {
  enabled: boolean;
  name: string;
  issuer: string;
  clientId: string;
  hasClientSecret: boolean;
  allowSignup: boolean;
  callbackUrl: string;
}
export interface IssueDetail {
  issue: Issue;
  comments: Comment[];
}
export const LANES: BoardLane[] = [
  { value: "todo", label: "todo" },
  { value: "in_progress", label: "in-progress" },
  { value: "done", label: "done" },
];
