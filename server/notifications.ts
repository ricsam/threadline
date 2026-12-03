import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { AppEnv } from "./api-access";
import type { IssueCloseReason, IssueHistoryChange, IssueHistoryEntry, ProjectAccessRequestStatus, User } from "../shared/types";
import { extractMentionUserIds } from "../shared/mentions";
import {
  describeNotification,
  describeProjectNotification,
  type NotificationEvent,
  type NotificationKind,
  type NotificationPage,
  type NotificationReason,
  type NotificationUpdates,
  type ProjectNotificationKind,
  type UserNotification,
} from "../shared/notifications";
import { anyWorkspaceIssueAccessParams, anyWorkspaceProjectAccessParams, visibleIssueInAnyWorkspaceSql, visibleIssueSql, visibleProjectInAnyWorkspaceSql } from "./project-access";

/** Unread activity by the same person on the same issue within this window joins one notification. */
export const NOTIFICATION_COALESCE_MS = 10 * 60 * 1000;
/** A notification stops gaining activity after this many events and a new one starts. */
const MAX_EVENTS = 20;
/** Each person keeps this many of their newest notifications; older ones are deleted. */
export const NOTIFICATION_RETENTION = 1000;
/** Longest long-poll a client may request, in seconds. */
export const NOTIFICATION_MAX_WAIT_SECONDS = 25;
/** Concurrent long-polls per person; further requests answer at once. */
const MAX_WAITERS = 20;
const PAGE_LIMIT = 50;
const EXCERPT_LENGTH = 240;

export type HistoryRecord = {
  id: number;
  issueId: string;
  actorId: string;
  action: IssueHistoryEntry["action"];
  changes: IssueHistoryChange[];
  createdAt: string;
};
type TextChange = Exclude<IssueHistoryChange, { field: "boardOrder" | "parent" | "subIssue" }>;

// Long-poll waiters per database and person. Writers only schedule wakeups.
const waiters = new WeakMap<Database, Map<string, Set<() => void>>>();
function wake(db: Database, userIds: Iterable<string>) {
  const registry = waiters.get(db);
  if (!registry) return;
  const callbacks = [...new Set(userIds)].flatMap((id) => [...(registry.get(id) ?? [])]);
  // Writers run synchronously inside their transaction, so by the next task it has
  // committed or rolled back. Woken requests re-read and keep waiting after a rollback.
  if (callbacks.length) setTimeout(() => callbacks.forEach((callback) => callback()), 0);
}

const nextSequence = (db: Database) =>
  (db.query("UPDATE notification_sequence SET value=value+1 WHERE id=1 RETURNING value").get() as { value: number }).value;

const textChange = (changes: IssueHistoryChange[], field: TextChange["field"]) =>
  changes.find((change) => change.field === field) as TextChange | undefined;
const mentions = (markdown: string | null | undefined) =>
  // Mentions are links with the mention: scheme; skip parsing text that has none.
  new Set(markdown && /mention:/i.test(markdown) ? extractMentionUserIds(markdown) : []);
const added = (change: TextChange | undefined) => {
  const before = mentions(change?.before);
  return new Set([...mentions(change?.after)].filter((id) => !before.has(id)));
};
/** Fields whose change is an update participants hear about. Card order, inherited
 * deadlines and deleted comments are not. */
const UPDATE_FIELDS = new Set<IssueHistoryChange["field"]>(["body", "state", "closeReason", "project", "boardLane", "deadlineAt"]);

/** Whom one history event concerns: every participant, and who it newly mentions. */
function scope(record: HistoryRecord): { participants: boolean; mentioned: Set<string>; mentionsEveryone: boolean } {
  const { action, changes } = record;
  switch (action) {
    // A new issue's participants are exactly the people its body mentions.
    case "created": return { participants: true, mentioned: mentions(textChange(changes, "body")?.after), mentionsEveryone: true };
    case "commented": return { participants: true, mentioned: mentions(textChange(changes, "comment")?.after), mentionsEveryone: false };
    // Editing a comment only notifies the people it newly mentions.
    case "comment_edited": return { participants: false, mentioned: added(textChange(changes, "comment")), mentionsEveryone: false };
    case "comment_deleted": return { participants: false, mentioned: new Set(), mentionsEveryone: false };
    case "updated": {
      const state = textChange(changes, "state");
      return {
        participants: changes.some((change) => UPDATE_FIELDS.has(change.field)),
        mentioned: added(textChange(changes, "body")),
        // Publishing a draft first shows it to everyone it mentions.
        mentionsEveryone: state?.before === "draft" && state.after === "open",
      };
    }
  }
}

/**
 * Called by recordHistory inside the mutation's transaction. Participants are the
 * people mentioned in the issue's body or comments (its tagged users); the actor,
 * people who cannot read the issue and personal drafts are skipped. Unread activity
 * by the same person on the same issue within NOTIFICATION_COALESCE_MS joins the
 * existing notification instead of creating another.
 */
export function recordNotifications(db: Database, record: HistoryRecord) {
  const concern = scope(record);
  if (!concern.participants && !concern.mentioned.size) return;
  const issue = db.query("SELECT workspaceId,isDraft FROM issues WHERE id=?").get(record.issueId) as { workspaceId: string; isDraft: number } | null;
  if (!issue || issue.isDraft) return;
  const recipients = new Set(concern.mentioned);
  if (concern.participants)
    for (const { userId } of db.query("SELECT userId FROM issue_tagged_users WHERE issueId=?").all(record.issueId) as { userId: string }[])
      recipients.add(userId);
  recipients.delete(record.actorId);
  if (!recipients.size) return;
  const readable = db.query(`SELECT 1 FROM issues i WHERE i.id=? AND ${visibleIssueSql}`);
  const changed: string[] = [];
  for (const userId of [...recipients].sort()) {
    const user = db.query("SELECT role FROM users WHERE id=?").get(userId) as { role: string } | null;
    if (!user || !readable.get(record.issueId, issue.workspaceId, userId, user.role, userId, userId)) continue;
    const mention = concern.mentionsEveryone || concern.mentioned.has(userId);
    const reason: NotificationReason = mention ? "mention" : "participant";
    const latest = db.query(`SELECT n.id,n.actorId,n.readAt,n.updatedAt,
        (SELECT COUNT(*) FROM notification_events e WHERE e.notificationId=n.id) AS events
      FROM notifications n WHERE n.userId=? AND n.issueId=? ORDER BY n.updatedAt DESC,n.id DESC LIMIT 1`)
      .get(userId, record.issueId) as { id: number; actorId: string; readAt: string | null; updatedAt: string; events: number } | null;
    const sequence = nextSequence(db);
    if (latest && latest.actorId === record.actorId && latest.readAt === null && latest.events < MAX_EVENTS
      && Date.parse(record.createdAt) - Date.parse(latest.updatedAt) <= NOTIFICATION_COALESCE_MS) {
      db.query(`UPDATE notifications SET updatedAt=MAX(updatedAt,?),sequence=?,
        reason=CASE WHEN ?='mention' THEN 'mention' ELSE reason END WHERE id=?`).run(record.createdAt, sequence, reason, latest.id);
      db.query("INSERT OR IGNORE INTO notification_events (notificationId,historyId,mention) VALUES (?,?,?)").run(latest.id, record.id, mention ? 1 : 0);
    } else {
      const { id } = db.query(`INSERT INTO notifications (userId,issueId,actorId,reason,createdAt,updatedAt,sequence)
        VALUES (?,?,?,?,?,?,?) RETURNING id`).get(userId, record.issueId, record.actorId, reason, record.createdAt, record.createdAt, sequence) as { id: number };
      db.query("INSERT INTO notification_events (notificationId,historyId,mention) VALUES (?,?,?)").run(id, record.id, mention ? 1 : 0);
      db.query(`DELETE FROM notifications WHERE id IN (SELECT id FROM notifications WHERE userId=?
        ORDER BY updatedAt DESC,id DESC LIMIT -1 OFFSET ?)`).run(userId, NOTIFICATION_RETENTION);
    }
    changed.push(userId);
  }
  wake(db, changed);
}

const trimRetention = (db: Database, userId: string) =>
  db.query(`DELETE FROM notifications WHERE id IN (SELECT id FROM notifications WHERE userId=?
    ORDER BY updatedAt DESC,id DESC LIMIT -1 OFFSET ?)`).run(userId, NOTIFICATION_RETENTION);

/**
 * Called inside the transaction that changed someone's access to a project: one
 * new notification for each recipient except the actor. Project notifications
 * never coalesce.
 */
export function recordProjectNotifications(db: Database, input: {
  userIds: string[]; projectId: string; requestId?: number | null; kind: ProjectNotificationKind; actorId: string; createdAt: string;
}) {
  const changed: string[] = [];
  for (const userId of [...new Set(input.userIds)].sort()) {
    if (userId === input.actorId) continue;
    db.query(`INSERT INTO notifications (userId,kind,projectId,requestId,actorId,reason,createdAt,updatedAt,sequence)
      VALUES (?,?,?,?,?,'project',?,?,?)`).run(userId, input.kind, input.projectId, input.requestId ?? null, input.actorId,
      input.createdAt, input.createdAt, nextSequence(db));
    trimRetention(db, userId);
    changed.push(userId);
  }
  wake(db, changed);
}

/**
 * A request stopped waiting for an answer (approved, declined or withdrawn):
 * the notifications that asked for one are read now, and every client showing
 * them refreshes to show the outcome.
 */
export function settleRequestNotifications(db: Database, requestId: number, time: string) {
  const rows = db.query("SELECT id,userId FROM notifications WHERE requestId=? AND kind='access_requested'").all(requestId) as { id: number; userId: string }[];
  const update = db.query("UPDATE notifications SET readAt=COALESCE(readAt,?),sequence=? WHERE id=?");
  for (const row of rows) update.run(time, nextSequence(db), row.id);
  wake(db, rows.map((row) => row.userId));
}

let parser: ReturnType<typeof createParser> | undefined;
function createParser() {
  return unified().use(remarkParse).use(remarkGfm);
}
type MarkdownNode = { type: string; value?: string; alt?: string | null; depth?: number; children?: MarkdownNode[] };
const BLOCKS = new Set(["paragraph", "heading", "blockquote", "listItem", "tableCell", "tableRow", "thematicBreak"]);
/** Readable plain text of saved Markdown: link and mention labels, image alt text,
 * no code blocks or raw HTML. Optionally without the leading title heading. */
export function markdownExcerpt(markdown: string, { withoutTitle = false, length = EXCERPT_LENGTH } = {}) {
  const tree = (parser ??= createParser()).parse(markdown) as MarkdownNode;
  let children = tree.children ?? [];
  if (withoutTitle && children[0]?.type === "heading") children = children.slice(1);
  let text = "";
  const walk = (node: MarkdownNode) => {
    if (text.length > length * 2) return;
    if (node.type === "code" || node.type === "html" || node.type === "definition" || node.type === "footnoteDefinition") return;
    if (node.type === "text" || node.type === "inlineCode") text += node.value ?? "";
    else if (node.type === "image" || node.type === "imageReference") text += node.alt ?? "";
    else if (node.type === "break") text += " ";
    for (const child of node.children ?? []) walk(child);
    if (BLOCKS.has(node.type)) text += " ";
  };
  children.forEach(walk);
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > length ? `${clean.slice(0, length - 1).trimEnd()}…` : clean;
}
// History rows never change, so excerpts of their comments can be reused across reads.
function excerptCache(limit = 5000) {
  const values = new Map<number, string>();
  return (historyId: number, markdown: string) => {
    let value = values.get(historyId);
    if (value === undefined) {
      value = markdownExcerpt(markdown);
      if (values.size >= limit) values.delete(values.keys().next().value!);
    } else values.delete(historyId);
    values.set(historyId, value);
    return value;
  };
}

function events(entry: { id: number; action: IssueHistoryEntry["action"]; changes: IssueHistoryChange[]; mentioned: boolean },
  excerpt: (historyId: number, markdown: string) => string): NotificationEvent[] {
  const { id: historyId, action, changes, mentioned } = entry;
  const change = (field: TextChange["field"]) => textChange(changes, field);
  switch (action) {
    case "created": return [{ type: "created", mentioned }];
    case "commented": return [{ type: "commented", mentioned, excerpt: excerpt(historyId, change("comment")?.after ?? "") }];
    case "comment_edited": return [{ type: "comment_edited", mentioned, excerpt: excerpt(historyId, change("comment")?.after ?? "") }];
    case "comment_deleted": return [];
    case "updated": {
      const result: NotificationEvent[] = [];
      const state = change("state"), project = change("project"), lane = change("boardLane"), deadline = change("deadlineAt");
      const published = state?.before === "draft" && state.after === "open";
      if (published) result.push({ type: "published", mentioned });
      else if (state?.after === "closed") result.push({ type: "closed", reason: (change("closeReason")?.after ?? null) as IssueCloseReason | null });
      else if (state?.before === "closed" && state.after === "open") result.push({ type: "reopened" });
      if (change("body")) result.push({ type: "edited", mentioned: mentioned && !published });
      if (project) result.push({ type: "project", project: project.after });
      // Changing project removes the old card; the project move already says so.
      if (lane && !(project && lane.after === null)) result.push({ type: "lane", lane: lane.after });
      if (deadline) result.push({ type: "deadline", deadlineAt: deadline.after });
      return result;
    }
  }
}

type NotificationRow = {
  id: number; kind: NotificationKind; issueId: number | null; targetProjectId: string | null; requestId: number | null;
  actorId: string; reason: NotificationReason; createdAt: string; updatedAt: string;
  sequence: number; readAt: string | null; number: number; title: string; body: string; closedAt: string | null;
  closeReason: IssueCloseReason | null; isDraft: number; workspaceSlug: string; workspaceName: string;
  projectName: string | null; targetProjectSlug: string | null; targetProjectName: string | null; actorName: string | null;
};
// Issue notifications describe an issue (and name its project); project
// notifications describe the project itself, in its own workspace.
const NOTIFICATION_SELECT = `SELECT n.id,n.kind,n.issueId,n.projectId AS targetProjectId,n.requestId,n.actorId,n.reason,
    n.createdAt,n.updatedAt,n.sequence,n.readAt,
    i.number,i.title,i.body,i.closedAt,i.closeReason,i.isDraft,COALESCE(w.slug,pw.slug) AS workspaceSlug,COALESCE(w.name,pw.name) AS workspaceName,
    ip.name AS projectName,p.slug AS targetProjectSlug,p.name AS targetProjectName,u.name AS actorName
  FROM notifications n LEFT JOIN issues i ON i.id=n.issueId LEFT JOIN workspaces w ON w.id=i.workspaceId
  LEFT JOIN projects ip ON ip.id=i.projectId LEFT JOIN projects p ON p.id=n.projectId
  LEFT JOIN workspaces pw ON pw.id=p.workspaceId LEFT JOIN users u ON u.id=n.actorId`;
/** Whether the reader may see a notification now: its issue, or (for clients
 * that ask for them) its project, under current permissions. */
const visibleNotificationSql = `((n.issueId IS NOT NULL AND ${visibleIssueInAnyWorkspaceSql})
  OR (n.issueId IS NULL AND ?=1 AND ${visibleProjectInAnyWorkspaceSql}))`;
const visibilityParams = (user: Pick<User, "id" | "role">, includeProjects: boolean) =>
  [...anyWorkspaceIssueAccessParams(user), includeProjects ? 1 : 0, ...anyWorkspaceProjectAccessParams(user)];
const cursorPattern = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\|([1-9][0-9]{0,15})$/;
const encodeCursor = (row: Pick<NotificationRow, "updatedAt" | "id">) => Buffer.from(`${row.updatedAt}|${row.id}`).toString("base64url");
function decodeCursor(value: string) {
  const match = cursorPattern.exec(Buffer.from(value, "base64url").toString());
  if (!match) throw new HTTPException(400, { message: "Invalid notification cursor" });
  return { updatedAt: match[1]!, id: Number(match[2]) };
}
const integer = (max: number) => z.string().regex(/^(0|[1-9][0-9]{0,15})$/).transform(Number)
  .refine((value) => Number.isSafeInteger(value) && value <= max);
const idField = z.string().regex(/^[1-9][0-9]{0,15}$/).refine((value) => Number.isSafeInteger(Number(value)));
const listQuery = z.object({
  filter: z.enum(["all", "unread"]).default("all"),
  limit: integer(PAGE_LIMIT).refine((value) => value > 0).optional(),
  before: z.string().min(1).max(200).optional(),
  include: z.literal("projects").optional(),
}).strict();
const updatesQuery = z.object({
  after: integer(Number.MAX_SAFE_INTEGER).optional(),
  wait: integer(NOTIFICATION_MAX_WAIT_SECONDS).optional(),
  include: z.literal("projects").optional(),
}).strict();
const readQuery = z.object({ include: z.literal("projects").optional() }).strict();
const readInput = z.union([
  z.object({ ids: z.array(idField).min(1).max(100).refine((ids) => new Set(ids).size === ids.length), read: z.boolean().default(true) }).strict(),
  z.object({ issueId: idField }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

export function notificationService(db: Database, baseUrl: string, options: {
  /** Whether the person may approve or decline requests for edit access to the project now. */
  canDecide?: (projectId: string, user: User) => boolean;
} = {}) {
  const registry = new Map<string, Set<() => void>>();
  waiters.set(db, registry);
  let closed = false;
  const excerpt = excerptCache();
  const latestSequence = (userId: string) =>
    (db.query("SELECT COALESCE(MAX(sequence),0) AS value FROM notifications WHERE userId=?").get(userId) as { value: number }).value;
  const unreadCount = (user: User, includeProjects: boolean) => (db.query(`SELECT COUNT(*) AS count FROM notifications n
    LEFT JOIN issues i ON i.id=n.issueId LEFT JOIN projects p ON p.id=n.projectId
    WHERE n.userId=? AND n.readAt IS NULL AND ${visibleNotificationSql}`).get(user.id, ...visibilityParams(user, includeProjects)) as { count: number }).count;
  type RequestRow = { id: number; projectId: string; status: ProjectAccessRequestStatus; message: string; userId: string; userName: string | null;
    decidedById: string | null; decidedByName: string | null; decidedAt: string | null };
  function serializeProject(row: NotificationRow, user: User): UserNotification {
    const request = row.requestId === null ? null : db.query(`SELECT r.id,r.projectId,r.status,r.message,r.userId,u.name AS userName,
        r.decidedById,d.name AS decidedByName,r.decidedAt FROM project_access_requests r
      LEFT JOIN users u ON u.id=r.userId LEFT JOIN users d ON d.id=r.decidedById WHERE r.id=?`).get(row.requestId) as RequestRow | null;
    const kind = row.kind as Exclude<NotificationKind, "issue">;
    const projectName = row.targetProjectName ?? "a project";
    const { action, detail } = describeProjectNotification(kind, projectName,
      request && { status: request.status, message: request.message, decidedBy: request.decidedByName === null ? null : { name: request.decidedByName } });
    const path = `/w/${encodeURIComponent(row.workspaceSlug)}/projects/${encodeURIComponent(row.targetProjectSlug ?? "")}`;
    return {
      kind, id: String(row.id), sequence: row.sequence, reason: row.reason, readAt: row.readAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
      actor: row.actorName === null ? null : { id: row.actorId, name: row.actorName },
      issue: null, events: [],
      project: {
        id: row.targetProjectId!, slug: row.targetProjectSlug ?? "", name: projectName,
        workspaceSlug: row.workspaceSlug, workspaceName: row.workspaceName, path, url: new URL(path, baseUrl).href,
      },
      request: request && {
        id: String(request.id), status: request.status, message: request.message,
        user: request.userName === null ? null : { id: request.userId, name: request.userName },
        decidedBy: request.decidedById === null || request.decidedByName === null ? null : { id: request.decidedById, name: request.decidedByName },
        decidedAt: request.decidedAt,
        canDecide: kind === "access_requested" && request.status === "pending" && !!options.canDecide?.(request.projectId, user),
      },
      action, detail, title: `${row.actorName ?? "Someone"} ${action}`,
    };
  }
  function serialize(row: NotificationRow, user: User): UserNotification {
    if (row.kind !== "issue") return serializeProject(row, user);
    const history = db.query(`SELECT h.id,h.action,h.changes,e.mention FROM notification_events e
      JOIN issue_history h ON h.id=e.historyId WHERE e.notificationId=? ORDER BY h.id`).all(row.id) as
      { id: number; action: IssueHistoryEntry["action"]; changes: string; mention: number }[];
    const list = history.flatMap((entry) => events({ id: entry.id, action: entry.action, changes: JSON.parse(entry.changes), mentioned: !!entry.mention }, excerpt));
    const needsBody = list.some((event) => event.type === "created" || event.type === "published" || ("mentioned" in event && event.mentioned && event.type === "edited"));
    const { action, detail } = describeNotification(list, row.number, needsBody ? markdownExcerpt(row.body, { withoutTitle: true }) : "");
    const path = `/w/${encodeURIComponent(row.workspaceSlug)}/issues/${row.number}`;
    return {
      kind: "issue", id: String(row.id), sequence: row.sequence, reason: row.reason, readAt: row.readAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
      actor: row.actorName === null ? null : { id: row.actorId, name: row.actorName },
      issue: {
        id: String(row.issueId), number: row.number, title: row.title,
        state: row.isDraft ? "draft" : row.closedAt ? "closed" : "open", closeReason: row.closedAt ? row.closeReason : null,
        workspaceSlug: row.workspaceSlug, workspaceName: row.workspaceName, projectName: row.projectName,
        path, url: new URL(path, baseUrl).href,
      },
      events: list, action, detail, title: `${row.actorName ?? "Someone"} ${action}`,
    };
  }
  function list(user: User, input: z.infer<typeof listQuery>): NotificationPage {
    const before = input.before === undefined ? null : decodeCursor(input.before);
    const limit = input.limit ?? 20;
    const includeProjects = input.include === "projects";
    const rows = db.query(`${NOTIFICATION_SELECT} WHERE n.userId=? AND (?=0 OR n.readAt IS NULL)
        AND (? IS NULL OR n.updatedAt<? OR (n.updatedAt=? AND n.id<?)) AND ${visibleNotificationSql}
      ORDER BY n.updatedAt DESC,n.id DESC LIMIT ?`)
      .all(user.id, input.filter === "unread" ? 1 : 0, before?.updatedAt ?? null, before?.updatedAt ?? null, before?.updatedAt ?? null,
        before?.id ?? null, ...visibilityParams(user, includeProjects), limit + 1) as NotificationRow[];
    const page = rows.slice(0, limit);
    return {
      notifications: page.map((row) => serialize(row, user)), unreadCount: unreadCount(user, includeProjects), latestSequence: latestSequence(user.id),
      nextBefore: rows.length > limit ? encodeCursor(page.at(-1)!) : null,
    };
  }
  /** Resolve once any of the person's notifications changed after `after`, or on timeout/abort. */
  async function waitForChange(userId: string, after: number, timeoutMs: number, signal?: AbortSignal) {
    const deadline = Date.now() + timeoutMs;
    while (!closed && !signal?.aborted && latestSequence(userId) <= after) {
      const remaining = deadline - Date.now();
      const listeners = registry.get(userId) ?? new Set<() => void>();
      if (remaining <= 0 || listeners.size >= MAX_WAITERS) return;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          listeners.delete(done);
          if (!listeners.size && registry.get(userId) === listeners) registry.delete(userId);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, remaining);
        listeners.add(done);
        registry.set(userId, listeners);
        signal?.addEventListener("abort", done, { once: true });
      });
    }
  }
  async function updates(user: User, input: z.infer<typeof updatesQuery>, signal?: AbortSignal): Promise<NotificationUpdates> {
    if (input.after !== undefined && input.wait) await waitForChange(user.id, input.after, input.wait * 1000, signal);
    if (closed) throw new HTTPException(503, { message: "Server is shutting down" });
    const includeProjects = input.include === "projects";
    const rows = input.after === undefined ? [] : db.query(`${NOTIFICATION_SELECT} WHERE n.userId=? AND n.sequence>? AND ${visibleNotificationSql}
      ORDER BY n.sequence LIMIT ?`).all(user.id, input.after, ...visibilityParams(user, includeProjects), PAGE_LIMIT + 1) as NotificationRow[];
    return {
      notifications: rows.slice(0, PAGE_LIMIT).map((row) => serialize(row, user)), unreadCount: unreadCount(user, includeProjects),
      latestSequence: latestSequence(user.id), hasMore: rows.length > PAGE_LIMIT,
    };
  }
  function markRead(user: User, input: z.infer<typeof readInput>, includeProjects = false) {
    const read = "read" in input ? input.read : true;
    const updated = db.transaction(() => {
      // Mark all read covers only what the client shows: clients without project
      // notifications leave them unread for the ones that show them.
      const [condition, params] = "ids" in input ? [`id IN (${input.ids.map(() => "?").join(",")})`, input.ids]
        : "issueId" in input ? ["issueId=?", [input.issueId]] : [includeProjects ? "1=1" : "issueId IS NOT NULL", []];
      const rows = db.query(`SELECT id FROM notifications WHERE userId=? AND ${condition} AND readAt IS ${read ? "NULL" : "NOT NULL"}`)
        .all(user.id, ...params) as { id: number }[];
      const time = new Date().toISOString();
      const update = db.query("UPDATE notifications SET readAt=?,sequence=? WHERE id=?");
      for (const { id } of rows) update.run(read ? time : null, nextSequence(db), id);
      return rows.length;
    }).immediate();
    if (updated) wake(db, [user.id]);
    return { updated, unreadCount: unreadCount(user, includeProjects), latestSequence: latestSequence(user.id) };
  }
  function register(app: Hono<AppEnv>, json: (c: any) => Promise<unknown>) {
    // Personal and cross-workspace: no workspace header. Each item carries its own
    // workspace, and issue and project permissions are rechecked on every read.
    app.get("/api/notifications", (c) => c.json(list(c.get("user"), listQuery.parse(c.req.query()))));
    app.get("/api/notifications/updates", async (c) =>
      c.json(await updates(c.get("user"), updatesQuery.parse(c.req.query()), c.req.raw.signal)));
    app.post("/api/notifications/read", async (c) => {
      const { include } = readQuery.parse(c.req.query());
      return c.json(markRead(c.get("user"), readInput.parse(await json(c)), include === "projects"));
    });
  }
  function close() {
    closed = true;
    for (const listeners of registry.values()) for (const done of [...listeners]) done();
    if (waiters.get(db) === registry) waiters.delete(db);
  }
  return { register, list, updates, markRead, waitForChange, close };
}
