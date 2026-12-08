import type { IssueHistoryChange } from "../shared/types";
import type { DeadlineConstraints } from "../shared/issue-deadlines";
import { clean, safeBody } from "./core";
import type { CommentObject, HistoryObject, IssueObject, IssueRef, Person } from "./model";
import { age, deadlineText, describe, formatDate, formatTime, grid, groups, indent, timeLeft, type GridOptions } from "./output";

/** How issues read in text: one-line rows with the web table's status columns, and
 * the describe-style overview of `issue view`. */
export type Format = { wide: boolean; noHeaders: boolean };

const closeReasons: Record<string, string> = { completed: "completed", not_planned: "not planned", duplicate: "duplicate" };
/** open, draft, closed, not-planned or duplicate: one token for columns. */
export function stateLabel(issue: Pick<IssueObject, "state" | "closeReason">): string {
  if (issue.state !== "closed") return issue.state;
  return issue.closeReason === "not_planned" ? "not-planned" : issue.closeReason === "duplicate" ? "duplicate" : "closed";
}
export const name = (person: Person | null | undefined) => person?.name ?? "unknown user";
export const issueLabel = (issue: { number: number }) => `!${issue.number}`;
const deadlineAt = (issue: IssueObject) => issue.deadline === undefined ? issue.deadlineAt ?? null : issue.deadline?.at ?? null;

export const ISSUE_COLUMNS = ["NUMBER", "STATE", "LANE", "DEADLINE", "RANK", "COMMENTS", "UPDATED", "TITLE"];
const WIDE_COLUMNS = ["NUMBER", "STATE", "PROJECT", "LANE", "DEADLINE", "RANK", "COMMENTS", "TAGS", "MENTIONS", "CREATOR", "CREATED", "UPDATED", "LINKS", "TITLE"];
/** The cells of one issue row; the title comes last so that it can be cut. */
export function issueCells(issue: IssueObject, wide: boolean, now = Date.now()): string[] {
  const lane = issue.boardLane ? `${issue.boardLane.label}${issue.boardLane.hidden ? " (hidden)" : ""}` : "-";
  const deadline = deadlineAt(issue);
  const common = { number: issueLabel(issue), state: stateLabel(issue), lane, deadline: deadline ? timeLeft(deadline, now) : "-",
    rank: String(issue.rank ?? 0), comments: issue.commentCount === null ? "-" : String(issue.commentCount), updated: age(issue.updatedAt, now), title: issue.title };
  if (!wide) return [common.number, common.state, common.lane, common.deadline, common.rank, common.comments, common.updated, common.title];
  const links = (issue.externalLinks ?? []).map((link) => link.status ?? "linked");
  return [common.number, common.state, issue.project?.slug ?? "-", common.lane, common.deadline, common.rank, common.comments,
    issue.labels.length ? issue.labels.map((tag) => `#${tag}`).join(" ") : "-",
    issue.taggedUsers.length ? issue.taggedUsers.map((person) => `@${name(person)}`).join(" ") : "-",
    name(issue.author), formatDate(issue.createdAt), common.updated, links.length ? links.join(",") : "-", common.title];
}
export function issueTable(issues: IssueObject[], format: Format, extra?: { header: string; cell: (issue: IssueObject) => string; first?: boolean }, options: GridOptions = {}): string {
  const headers = format.wide ? WIDE_COLUMNS : ISSUE_COLUMNS;
  const rows = issues.map((issue) => issueCells(issue, format.wide));
  if (!extra) return grid(headers, rows, { noHeaders: format.noHeaders, ...options });
  return grid(extra.first ? [extra.header, ...headers] : [...headers.slice(0, -1), extra.header, headers.at(-1)!],
    issues.map((issue, index) => extra.first ? [extra.cell(issue), ...rows[index]!] : [...rows[index]!.slice(0, -1), extra.cell(issue), rows[index]!.at(-1)!]),
    { noHeaders: format.noHeaders, ...options });
}
/** Several issue tables (board lanes, status sections) with shared column widths. */
export function issueGroups(lists: IssueObject[][], format: Format, options: GridOptions = {}): string[] {
  return groups(format.wide ? WIDE_COLUMNS : ISSUE_COLUMNS, lists.map((issues) => issues.map((issue) => issueCells(issue, format.wide))), { noHeaders: format.noHeaders, ...options });
}
/** !12 Title [open, Website, in-progress, 20d left] for receipts. */
export function headline(issue: IssueObject, now = Date.now()): string {
  const deadline = deadlineAt(issue);
  const facts = [stateLabel(issue), issue.project?.name, issue.boardLane?.label, deadline ? timeLeft(deadline, now) : undefined].filter(Boolean);
  return `${issueLabel(issue)} ${clean(issue.title)} [${facts.join(", ")}]`;
}

/** Mention links read as @Name with the member's current name; uploads get absolute URLs. */
export function readableMarkdown(markdown: string, people: Person[] = [], origin?: string): string {
  const names = new Map(people.map((person) => [person.id, person.name]));
  const text = safeBody(markdown).replace(/\[@((?:\\.|[^\]\\])*)\]\(mention:([0-9a-fA-F-]{36})\)/g, (_, label: string, id: string) =>
    `@${names.get(id.toLowerCase()) ?? label.replace(/\\(.)/g, "$1")}`);
  return origin ? text.replace(/\]\(\/api\/uploads\//g, `](${origin}/api/uploads/`) : text;
}
/** The body without its leading title heading, which the overview already shows. */
export function withoutTitle(body: string): string {
  const atx = /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+[^\r\n]*(?:\r?\n|$)/.exec(body);
  if (atx) return body.slice(atx[0].length);
  const setext = /^(?:[ \t]*\r?\n)* {0,3}\S[^\r\n]*\r?\n {0,3}(?:=+|-+)[ \t]*(?:\r?\n|$)/.exec(body);
  return setext ? body.slice(setext[0].length) : body;
}
const ago = (at: string, now: number) => { const value = age(at, now); return value === "now" ? "just now" : `${value} ago`; };

const ref = (issue: IssueRef) => `${issueLabel(issue)} ${clean(issue.title)}`;
const refList = (issues: IssueRef[]) => issues.map((issue) => `${issueLabel(issue)}  ${issue.state.padEnd(6)}  ${clean(issue.title)}`);
function stateLine(issue: IssueObject, now: number): string {
  if (issue.state !== "closed") return issue.state === "draft" ? "draft (only you can see it; publish it with threadline issue publish)" : "open";
  const reason = issue.closeReason === "duplicate" ? `as a duplicate of ${issue.duplicateOf ? ref(issue.duplicateOf) : "an issue you cannot see"}`
    : issue.closeReason === "not_planned" ? "as not planned" : "as completed";
  return `closed ${reason}${issue.closedBy ? ` by ${name(issue.closedBy)}` : ""}${issue.closedAt ? ` on ${formatTime(issue.closedAt, true)} (${ago(issue.closedAt, now)})` : ""}`;
}
function deadlineLines(issue: IssueObject, constraints: DeadlineConstraints | null | undefined, now: number): string[] {
  const at = deadlineAt(issue);
  const lines = [at ? `${deadlineText(at, now)}${issue.deadline?.inherited ? `, inherited from ${issue.deadline.source ? ref({ ...issue.deadline.source, url: "" }) : "an issue you cannot see"}` : ""}` : "none"];
  if (constraints?.max) lines.push(`no later than ${formatTime(constraints.max.at, true)} (${constraints.max.issue ? `deadline of ${ref({ ...constraints.max.issue, url: "" })}` : "set on an issue you cannot see"})`);
  if (constraints?.min) lines.push(`no earlier than ${formatTime(constraints.min.at, true)} (${constraints.min.issue ? `deadline of ${ref({ ...constraints.min.issue, url: "" })}` : "set on an issue you cannot see"})`);
  return lines;
}
function linkLines(issue: IssueObject): string[] {
  return (issue.externalLinks ?? []).flatMap((link) => [
    `${clean(link.title)}${link.status ? ` (${clean(link.status)})` : ""}  ${clean(link.url)}`,
    ...(link.r5d?.sessions ?? []).map((session) => `  Octomerge session ${clean(session.title)} (${clean(session.status)})`),
  ]);
}
/** The badges tools attached, such as CI · Passing  ci/build  https://ci.example.com/runs/42. */
function badgeLines(issue: IssueObject): string[] {
  return (issue.badges ?? []).map((badge) =>
    clean(`${badge.label}${badge.status ? ` · ${badge.status}` : ""}  ${badge.source}/${badge.key}${badge.url ? `  ${badge.url}` : ""}`));
}
export type IssueView = { issue: IssueObject & { references?: (IssueRef & { duplicate: boolean })[]; deadlineConstraints?: DeadlineConstraints | null };
  comments: CommentObject[]; history: HistoryObject[]; historyHasMore: boolean };
/** The issue page as text: overview fields, body, discussion, then recent activity. */
export function issueOverview(view: IssueView, now = Date.now(), recent = 5): string {
  const { issue } = view;
  const closed = issue.dependencies.filter((item) => item.state === "closed").length;
  const people = [...issue.taggedUsers, issue.author, ...view.comments.map((comment) => comment.author)];
  const references = issue.references ?? [];
  const overview = describe([
    ["URL", issue.url],
    ["State", stateLine(issue, now)],
    ["Project", issue.project ? `${issue.project.name} (${issue.project.slug})${issue.project.archived ? ", archived" : ""}` : "none"],
    ["Lane", issue.boardLane ? `${issue.boardLane.label}${issue.boardLane.hidden ? " (hidden lane)" : ""}` : issue.project ? "not on the project board" : "none"],
    ["Deadline", deadlineLines(issue, issue.deadlineConstraints, now)],
    ["Rank", String(issue.rank ?? 0)],
    ["Tags", issue.labels.length ? issue.labels.map((tag) => `#${tag}`).join(" ") : "none"],
    ["Mentions", issue.taggedUsers.length ? issue.taggedUsers.map((person) => `@${name(person)}`).join(" ") : "none"],
    ["Created", `${formatTime(issue.createdAt, true)} by ${name(issue.author)} (updated ${ago(issue.updatedAt, now)}, ${formatTime(issue.updatedAt)})`],
    ["Access", issue.canEdit ? "you can edit it" : issue.access === "full" ? "read-only: its project is archived" : "read-only"],
    ["Depends on", issue.dependencies.length ? [`${closed} of ${issue.dependencies.length} closed`, ...refList(issue.dependencies)] : "none"],
    ["Blocks", issue.dependents.length ? refList(issue.dependents) : "none"],
    ["Referenced in", references.length ? references.map((item) => `${issueLabel(item)}  ${item.state.padEnd(6)}  ${clean(item.title)}${item.duplicate ? " (marks this as its duplicate)" : ""}`) : "none"],
    ["Links", linkLines(issue).length ? linkLines(issue) : "none"],
    // Only issues with badges list them; issue annotations shows every kind.
    ["Badges", badgeLines(issue).length ? badgeLines(issue) : undefined],
    ["Comments", String(view.comments.length)],
  ]);
  const origin = new URL(issue.url).origin;
  const discussion = view.comments.map((comment) => [
    `  ${name(comment.author)}, ${formatTime(comment.createdAt, true)}${comment.updatedAt !== comment.createdAt ? ` (edited ${formatTime(comment.updatedAt)})` : ""}  [comment ${comment.id}]`,
    indent(readableMarkdown(comment.body, people, origin).trim(), "    "),
  ].join("\n"));
  const shown = view.history.slice(0, recent);
  const total = view.historyHasMore ? undefined : view.history.length;
  const body = readableMarkdown(withoutTitle(issue.body), people, origin).trim();
  return [
    `${issueLabel(issue)} ${clean(issue.title)}`, overview,
    ...(body ? ["", body] : []),
    ...(view.comments.length ? ["", `Discussion (${view.comments.length})`, discussion.join("\n\n")] : []),
    ...(shown.length ? ["", `Recent activity (latest ${shown.length}${total === undefined ? `; threadline issue history ${issue.number} shows all` : ` of ${total}`})`,
      ...shown.map((entry) => `  ${formatTime(entry.createdAt)}  ${historyText(entry)}`)] : []),
  ].join("\n");
}

const fieldNames: Record<string, string> = { body: "description", state: "state", closeReason: "close reason", project: "project", boardLane: "lane",
  comment: "comment", deadlineAt: "deadline", effectiveDeadline: "effective deadline" };
function value(change: Extract<IssueHistoryChange, { before: string | null }>, which: "before" | "after"): string {
  const raw = change[which];
  if (raw === null) return change.field === "project" ? "No project" : change.field === "boardLane" ? "off the board" : "none";
  if (change.field === "deadlineAt" || change.field === "effectiveDeadline") return formatTime(raw, true);
  if (change.field === "closeReason") return closeReasons[raw] ?? raw;
  return clean(raw);
}
/** One history entry in a sentence, such as "Richie moved it to in-progress". */
export function historyText(entry: HistoryObject): string {
  const actor = name(entry.actor);
  if (entry.action === "created") return `${actor} created it`;
  if (entry.action === "commented") return `${actor} commented`;
  if (entry.action === "comment_edited") return `${actor} edited a comment`;
  if (entry.action === "comment_deleted") return `${actor} deleted a comment`;
  const reason = entry.changes.find((change) => change.field === "closeReason")?.after;
  const parts = entry.changes.flatMap((change): string[] => {
    switch (change.field) {
      case "body": return ["edited the description"];
      case "state": return [change.after === "closed" ? `closed it${reason === "not_planned" ? " as not planned" : reason === "duplicate" ? " as a duplicate" : ""}`
        : change.before === "draft" ? "published it" : change.after === "open" ? "reopened it" : `set the state to ${change.after}`];
      case "closeReason": return change.after && !entry.changes.some((item) => item.field === "state") ? [`set the close reason to ${value(change, "after")}`] : [];
      case "project": return [`moved it to ${value(change, "after")}`];
      case "boardLane": return [change.after === null ? "took it off the board" : `moved it to ${value(change, "after")}`];
      case "deadlineAt": return [change.after === null ? "removed the deadline" : `set the deadline to ${value(change, "after")}`];
      case "effectiveDeadline": return [];
      case "boardOrder": return change.before && change.after && !("unavailable" in change.before) && !("unavailable" in change.after) && change.before.lane === change.after.lane ? ["reordered it on the board"] : [];
      case "parent": case "subIssue": return [`changed its ${change.field === "parent" ? "parent" : "sub-issue"}`];
      default: return [`changed the ${fieldNames[(change as { field: string }).field] ?? "issue"}`];
    }
  });
  return `${actor} ${parts.length ? parts.join(", ") : "updated it"}`;
}
/** Full history entries with their field changes. */
export function historyDetails(entry: HistoryObject): string {
  const commentEntry = entry.action === "commented" || entry.action === "comment_edited" || entry.action === "comment_deleted";
  const ownDeadline = entry.changes.some((change) => change.field === "deadlineAt");
  const lines = entry.changes.flatMap((change): string[] => {
    if (change.field === "boardOrder" || change.field === "parent" || change.field === "subIssue") return [];
    // The sentence already says so.
    if (change.field === "comment" && commentEntry || change.field === "effectiveDeadline" && ownDeadline) return [];
    if (change.field === "body" || change.field === "comment") return [`${fieldNames[change.field]} ${change.before === null ? "added" : change.after === null ? "removed" : "changed"}`];
    return [`${fieldNames[change.field] ?? change.field}: ${value(change, "before")} -> ${value(change, "after")}`];
  });
  return [`${formatTime(entry.createdAt, true)}  ${historyText(entry)}`, ...lines.map((line) => `    ${line}`)].join("\n");
}
