import type { IssueCloseReason, IssueState, ProjectAccessRequestStatus } from "./types";

/**
 * Why a notification reached you. `mention`: the activity mentioned you (a new
 * issue, an edit or comment adding your mention, or publishing a draft that
 * mentions you). `participant`: you are mentioned somewhere in the issue
 * (its body or a comment) and it changed or got a comment. `project`: it is
 * about your access to a project, or a request you can decide.
 */
export type NotificationReason = "mention" | "participant" | "project";

/**
 * What a project notification is about. `access_requested`: someone asked for
 * edit access to a project whose requests you decide. `access_approved` and
 * `access_declined`: the answer to your request. `editor_added`: you were made an
 * editor. `owner_assigned`: you were made the owner.
 */
export type ProjectNotificationKind = "access_requested" | "access_approved" | "access_declined" | "editor_added" | "owner_assigned";
export type NotificationKind = "issue" | ProjectNotificationKind;

/**
 * Clients that show project notifications ask for them with `include=projects`
 * on every notifications request; without it they are left out of lists, updates,
 * unread counts and mark-all-read, so older clients, which expect every
 * notification to have an issue, keep working.
 */
export const PROJECT_NOTIFICATIONS_QUERY = "include=projects";

/** One recorded change behind a notification, oldest first. */
export type NotificationEvent =
  | { type: "created"; mentioned: boolean }
  | { type: "published"; mentioned: boolean }
  | { type: "edited"; mentioned: boolean }
  | { type: "commented"; mentioned: boolean; excerpt: string }
  | { type: "comment_edited"; mentioned: boolean; excerpt: string }
  | { type: "closed"; reason: IssueCloseReason | null }
  | { type: "reopened" }
  | { type: "project"; project: string | null }
  | { type: "lane"; lane: string | null }
  | { type: "deadline"; deadlineAt: string | null };

interface NotificationBase {
  id: string;
  /** Increases whenever this notification gains activity or changes read state. */
  sequence: number;
  reason: NotificationReason;
  readAt: string | null;
  /** First and latest activity time. */
  createdAt: string;
  updatedAt: string;
  /** The person whose activity this is; null when the account is unavailable. */
  actor: { id: string; name: string } | null;
  /** Plain-text headline, such as "Alice commented on !12". */
  title: string;
  /** The headline without the actor's name, such as "commented on !12". */
  action: string;
  /** Plain-text detail: a comment or body excerpt, or the other changes. */
  detail: string;
}

export interface IssueNotification extends NotificationBase {
  kind: "issue";
  issue: {
    id: string;
    number: number;
    title: string;
    state: IssueState;
    closeReason: IssueCloseReason | null;
    workspaceSlug: string;
    workspaceName: string;
    projectName: string | null;
    /** Canonical root-relative path, /w/SLUG/issues/NUMBER. */
    path: string;
    /** Absolute canonical URL on this server. */
    url: string;
  };
  events: NotificationEvent[];
  project?: undefined;
  request?: undefined;
}

/** About a project rather than an issue: only for clients that ask with `include=projects`. */
export interface ProjectNotification extends NotificationBase {
  kind: ProjectNotificationKind;
  issue: null;
  events: [];
  project: {
    id: string;
    slug: string;
    name: string;
    workspaceSlug: string;
    workspaceName: string;
    /** Canonical root-relative path, /w/SLUG/projects/PROJECT. */
    path: string;
    /** Absolute canonical URL on this server. */
    url: string;
  };
  /** The edit-access request the notification is about, as it is now. */
  request: {
    id: string;
    status: ProjectAccessRequestStatus;
    message: string;
    user: { id: string; name: string } | null;
    decidedBy: { id: string; name: string } | null;
    decidedAt: string | null;
    /** You can approve or decline it now. */
    canDecide: boolean;
  } | null;
}

export type UserNotification = IssueNotification | ProjectNotification;

export interface NotificationPage {
  notifications: UserNotification[];
  unreadCount: number;
  /** Highest sequence of any of your notifications; poll updates after it. */
  latestSequence: number;
  /** Opaque cursor for the next (older) page, or null. */
  nextBefore: string | null;
}

export interface NotificationUpdates {
  /** Notifications that changed after the requested sequence, oldest change first. */
  notifications: UserNotification[];
  unreadCount: number;
  latestSequence: number;
  /** More changes are waiting: request again after the last returned sequence. */
  hasMore: boolean;
}

const closeSuffix = (reason: IssueCloseReason | null) =>
  reason === "not_planned" ? " as not planned" : reason === "duplicate" ? " as a duplicate" : "";

function changeLabel(event: NotificationEvent): string | null {
  switch (event.type) {
    case "closed": return `Closed${closeSuffix(event.reason)}`;
    case "reopened": return "Reopened";
    case "project": return event.project === null ? "Moved to No project" : `Moved to ${event.project}`;
    case "lane": return event.lane === null ? "Removed from the board" : `Moved to ${event.lane}`;
    case "deadline": return event.deadlineAt === null ? "Deadline removed" : "Deadline changed";
    case "edited": return "Edited";
    case "published": return "Published";
    default: return null;
  }
}

/**
 * Headline and detail text for a notification, shared by the web inbox and
 * native clients. The most important activity names the notification; the
 * detail shows the newest comment (or the mentioning body) and other changes.
 */
export function describeNotification(events: NotificationEvent[], number: number, bodyExcerpt = ""): { action: string; detail: string } {
  const ref = `!${number}`;
  const mentioned = events.some((event) => "mentioned" in event && event.mentioned);
  const comments = events.filter((event) => event.type === "commented");
  const latestComment = [...events].reverse().find((event) => event.type === "commented" || event.type === "comment_edited") as
    Extract<NotificationEvent, { excerpt: string }> | undefined;
  const latest = <T extends NotificationEvent["type"]>(type: T) =>
    [...events].reverse().find((event) => event.type === type) as Extract<NotificationEvent, { type: T }> | undefined;
  const closed = latest("closed"), reopened = latest("reopened"), project = latest("project"), lane = latest("lane"), deadline = latest("deadline");
  // A close and a reopen in one notification: the later one wins.
  const lifecycle = [...events].reverse().find((event) => event.type === "closed" || event.type === "reopened");
  let action: string;
  let main: NotificationEvent["type"] | "mention";
  if (mentioned) { action = `mentioned you in ${ref}`; main = "mention"; }
  else if (latest("published")) { action = `published ${ref}`; main = "published"; }
  else if (latest("created")) { action = `created ${ref}`; main = "created"; }
  else if (lifecycle?.type === "closed" && closed) { action = `closed ${ref}${closeSuffix(closed.reason)}`; main = "closed"; }
  else if (lifecycle?.type === "reopened" && reopened) { action = `reopened ${ref}`; main = "reopened"; }
  else if (comments.length) { action = comments.length === 1 ? `commented on ${ref}` : `left ${comments.length} comments on ${ref}`; main = "commented"; }
  else if (project) { action = project.project === null ? `moved ${ref} to No project` : `moved ${ref} to ${project.project}`; main = "project"; }
  else if (lane) { action = lane.lane === null ? `removed ${ref} from the board` : `moved ${ref} to ${lane.lane}`; main = "lane"; }
  else if (deadline) { action = deadline.deadlineAt === null ? `removed the deadline of ${ref}` : `changed the deadline of ${ref}`; main = "deadline"; }
  else if (latest("edited")) { action = `edited ${ref}`; main = "edited"; }
  else if (latest("comment_edited")) { action = `edited a comment on ${ref}`; main = "comment_edited"; }
  else { action = `updated ${ref}`; main = "edited"; }
  const others: string[] = [];
  for (const event of [lifecycle, project, lane, deadline, latest("edited")]) {
    if (!event || event.type === main) continue;
    // A mention notification already says the body changed.
    if (main === "mention" && event.type === "edited") continue;
    const label = changeLabel(event);
    if (label && !others.includes(label)) others.push(label);
  }
  const text = latestComment?.excerpt || (mentioned || main === "created" || main === "published" ? bodyExcerpt : "");
  const detail = [text, others.join(" · ")].filter(Boolean).join(text && others.length ? " — " : "");
  return { action, detail };
}

/**
 * Headline and detail text for a project notification. A request's detail is the
 * requester's note, then what became of the request once it is no longer pending.
 */
export function describeProjectNotification(kind: ProjectNotificationKind, projectName: string,
  request: { status: ProjectAccessRequestStatus; message: string; decidedBy: { name: string } | null } | null): { action: string; detail: string } {
  switch (kind) {
    case "access_requested": {
      const outcome = !request || request.status === "pending" ? ""
        : request.status === "withdrawn" ? "Withdrawn"
        : `${request.status === "approved" ? "Approved" : "Declined"}${request.decidedBy ? ` by ${request.decidedBy.name}` : ""}`;
      return { action: `requested edit access to ${projectName}`, detail: [request?.message.trim() ? `“${request.message.trim()}”` : "", outcome].filter(Boolean).join(" — ") };
    }
    case "access_approved": return { action: `approved your request for edit access to ${projectName}`, detail: "You are an editor: you can change the project, its issues and its board." };
    case "access_declined": return { action: `declined your request for edit access to ${projectName}`, detail: "" };
    case "editor_added": return { action: `made you an editor of ${projectName}`, detail: "You can change the project, its issues and its board." };
    case "owner_assigned": return { action: `made you the owner of ${projectName}`, detail: "You manage its board and editors and decide its edit-access requests." };
  }
}
