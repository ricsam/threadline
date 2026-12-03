import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { LANES, type BoardCard, type BoardLaneAction, type BoardProjectMove, type BoardSettings, type User } from "../shared/types";
import type { PluginEvent } from "../shared/plugins";
import { isLabel } from "../shared/hashtag-matches";
import { MAX_BOARD_SYNC_PROJECTS } from "../shared/board-project-sync";
import { appendIssueLabels, extractIssueLabels } from "../shared/labels";
import { deriveIssueTitle, ISSUE_BODY_MAX_LENGTH } from "../shared/issue-content";
import { extractMentionUserIds } from "../shared/mentions";
import { removeAutomationTags } from "./board-tags";
import { projectAccess, workspaceIdFor } from "./project-access";
import { attachmentIds, canReadAttachment, retainAttachmentReferences } from "./attachments";
import { syncIssueTaggedUsers } from "./db";
import { issueEventTime, issueSnapshot, recordHistory, recordIssueChange } from "./history";
import type { dependencyService } from "./issue-dependencies";
import type { deadlineService } from "./issue-deadlines";

const fail = (status: 400 | 403 | 404 | 409 | 413, message: string): never => { throw new HTTPException(status, { message }); };
const lane = z.string().min(1).max(100);
const tags = z.array(z.string().max(50).refine(isLabel)).min(1).max(30);
export const boardActionField = z.discriminatedUnion("type", [
  z.object({ type: z.literal("close") }).strict(),
  z.object({ type: z.literal("reopen") }).strict(),
  z.object({ type: z.literal("addTags"), tags }).strict(),
  z.object({ type: z.literal("removeTags"), tags }).strict(),
  z.object({ type: z.literal("comment"), body: z.string().trim().min(1).max(100000) }).strict(),
  z.object({ type: z.literal("moveRelated"), relation: z.enum(["children", "parents", "both"]), transitive: z.boolean(), scope: z.enum(["current", "project", "both"]), projectLane: lane.optional() }).strict(),
  z.object({ type: z.literal("moveToProject"), lane }).strict(),
]);
export const laneTriggersField = z.record(lane, z.array(boardActionField).max(20)).refine((v) => Object.keys(v).length <= 33);
const projectSyncSource = z.object({ projectId: z.string().min(1).max(100), laneMapping: z.record(lane, lane).refine((v) => Object.keys(v).length <= 33) }).strict();
export const projectSyncField = z.union([
  projectSyncSource,
  z.array(projectSyncSource).max(MAX_BOARD_SYNC_PROJECTS).refine((sources) => new Set(sources.map((s) => s.projectId)).size === sources.length, "Duplicate sync source project"),
]).nullable();

export function projectBoardSettings(db: Database, projectId: string): BoardSettings {
  const row = db.query("SELECT lanes,customLanes,laneLabels,laneTriggers FROM project_boards WHERE projectId=?").get(projectId) as
    { lanes: string; customLanes: string; laneLabels: string; laneTriggers: string } | null;
  return { lanes: row ? JSON.parse(row.lanes) : LANES.map((l) => l.value), customLanes: JSON.parse(row?.customLanes ?? "[]"),
    laneLabels: JSON.parse(row?.laneLabels ?? "{}"), laneTriggers: JSON.parse(row?.laneTriggers ?? "{}"), cards: [] };
}
export function laneLabel(board: BoardSettings, value: string) {
  return board.laneLabels?.[value] ?? [...LANES, ...board.customLanes].find((l) => l.value === value)?.label ?? value;
}
/** Stable value takes precedence; labels are exact, case-sensitive and unique. */
export function resolveProjectLane(board: BoardSettings, reference: string): string {
  const definitions = [...LANES, ...board.customLanes];
  const direct = definitions.find((l) => l.value === reference);
  const matches = direct ? [direct.value] : definitions.filter((l) => laneLabel(board, l.value) === reference).map((l) => l.value);
  if (matches.length !== 1 || !board.lanes.includes(matches[0]!)) fail(400, "Unknown, ambiguous or inactive project destination lane");
  return matches[0]!;
}

type IssueRow = { id: string; workspaceId: string; projectId: string | null; authorId: string; isDraft: number; body: string; title: string };
type Snapshot = ReturnType<typeof issueSnapshot>;
export type AutomationSource = {
  kind: "project" | "saved"; id: string; settings: BoardSettings; moveCurrent?: (issueId: string, lane: string) => void;
  /** Saved boards: mirrored lane → source project → project lane (mirroredLanes). */
  mirrors?: ReadonlyMap<string, ReadonlyMap<string, string>>;
};
export type AutomationContext = {
  touch: (id: string, before?: Snapshot) => void;
  /** Runs destination lane actions; returns the best-effort project moves of mirrored lanes. */
  enter: (source: AutomationSource, entries: BoardCard[]) => BoardProjectMove[];
};

/** All effects stay in the caller's transaction; plugin hooks only observe commits. */
export function boardAutomation(db: Database, dependencies: ReturnType<typeof dependencyService>, emit: (event: PluginEvent) => void, deadlines: ReturnType<typeof deadlineService>) {
  const access = projectAccess(db);
  function readable(id: string, user: User): IssueRow {
    const row = db.query("SELECT CAST(id AS TEXT) AS id,workspaceId,projectId,authorId,isDraft,body,title FROM issues WHERE id=?").get(id) as IssueRow | null;
    if (!row || row.workspaceId !== workspaceIdFor(user)) return fail(404, "Issue not found");
    access.requireIssueRead(row, user);
    return row;
  }
  function active(id: string, user: User, write = true) {
    const row = readable(id, user);
    if (write) access.requireIssueWrite(row, user);
    if (row.isDraft) fail(409, "Publish draft issue before running lane actions");
    if (row.projectId && (db.query("SELECT archivedAt FROM projects WHERE id=?").get(row.projectId) as { archivedAt: string | null }).archivedAt)
      fail(409, "Project is archived");
    return row;
  }
  function validateText(body: string, user: User) {
    for (const id of extractMentionUserIds(body)) if (!db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceIdFor(user), id)) fail(400, "Unknown workspace user");
    for (const id of attachmentIds(body)) if (!canReadAttachment(db, id, user)) fail(404, "Attachment not found");
  }
  function validateConfig(settings: BoardSettings, user: User, kind: "project" | "saved") {
    const triggers = laneTriggersField.parse(settings.laneTriggers ?? {});
    for (const [destination, actions] of Object.entries(triggers)) {
      if (!settings.lanes.includes(destination)) fail(400, "Lane actions require an active lane");
      for (const action of actions) {
        if (kind === "project" && (action.type === "moveToProject" || action.type === "moveRelated" && (action.scope !== "current" || action.projectLane !== undefined)))
          fail(400, "Project board actions can only move on the current project board");
        if (action.type === "moveRelated" && action.scope === "current" && action.projectLane !== undefined) fail(400, "Project destination requires project scope");
        if (action.type === "comment") validateText(action.body, user);
        const reference = action.type === "moveToProject" ? action.lane : action.type === "moveRelated" && action.scope !== "current" ? action.projectLane ?? laneLabel(settings, destination) : undefined;
        if (reference !== undefined) {
          // Saved boards can contain future issues from different projects. A
          // configured reference must resolve on at least one readable active
          // project; every actual issue destination is revalidated on execution.
          const projects = db.query("SELECT id FROM projects WHERE workspaceId=? AND archivedAt IS NULL").all(workspaceIdFor(user)) as { id: string }[];
          if (!projects.some((p) => {
            if (!access.canRead(p.id, user)) return false;
            try { resolveProjectLane(projectBoardSettings(db, p.id), reference); return true; } catch { return false; }
          })) fail(400, "No accessible active project destination lane matches this action");
        }
      }
    }
  }
  function transaction<T>(user: User, initialIds: string[], mutate: (ctx: AutomationContext) => T, trackOrder = false): T {
    const events: PluginEvent[] = [];
    const result = deadlines.transaction(user, () => db.transaction(() => {
      const snapshots = new Map<string, Snapshot>();
      const beforeBoards = new Map();
      const touch = (id: string, before?: Snapshot) => {
        if (!snapshots.has(id)) snapshots.set(id, before === undefined ? issueSnapshot(db, id, beforeBoards) : before);
        if (snapshots.size > 1000) fail(413, "Lane action exceeds 1000 affected issues");
      };
      initialIds.forEach((id) => touch(id));
      let operations = 0;
      const spend = () => { if (++operations > 20000) fail(413, "Lane actions exceed 20000 operations"); };
      function moveProject(id: string, reference: string, expectedProject?: string) {
        spend();
        const row = active(id, user);
        if (!row.projectId || expectedProject && row.projectId !== expectedProject) fail(400, "Related issue does not belong to the destination project");
        const destination = resolveProjectLane(projectBoardSettings(db, row.projectId!), reference);
        // Closed issues can join a project lane, just as they can keep or change one.
        touch(id);
        const position = (db.query("SELECT COALESCE(MAX(position),0)+1 AS position FROM board_issues WHERE projectId=? AND lane=?").get(row.projectId, destination) as { position: number }).position;
        db.query(`INSERT INTO board_issues (projectId,issueId,lane,position) VALUES (?,?,?,?)
          ON CONFLICT(projectId,issueId) DO UPDATE SET lane=excluded.lane,position=excluded.position WHERE board_issues.lane!=excluded.lane`).run(row.projectId, id, destination, position);
      }
      // Best effort, unlike actions: an issue that cannot follow keeps its project
      // placement while the saved-board placement still succeeds, and the caller
      // reports why. Like other automatic moves, it never runs project-board triggers.
      function mirror(id: string, lane: string, targets: ReadonlyMap<string, string>): BoardProjectMove {
        spend();
        const row = db.query("SELECT CAST(id AS TEXT) AS id,workspaceId,projectId,authorId,isDraft FROM issues WHERE id=?").get(id) as Omit<IssueRow, "body" | "title"> | null;
        const projectId = row?.projectId ?? null;
        const projectLane = projectId === null ? null : targets.get(projectId) ?? null;
        const outcome = (result: BoardProjectMove["result"], detail: Pick<BoardProjectMove, "from" | "reason">): BoardProjectMove =>
          ({ issueId: id, lane, projectId, projectLane, result, ...detail });
        if (!row || row.workspaceId !== workspaceIdFor(user) || !access.canReadIssue(row, user)) return outcome("skipped", { reason: "permission" });
        if (projectLane === null) return outcome("skipped", { reason: "notMapped" });
        if (row.isDraft) return outcome("skipped", { reason: "draft" });
        if (!access.canWriteIssue(row, user)) return outcome("skipped", { reason: "permission" });
        const project = db.query("SELECT archivedAt FROM projects WHERE id=?").get(projectId) as { archivedAt: string | null } | null;
        if (!project) return outcome("skipped", { reason: "notMapped" });
        if (project.archivedAt) return outcome("skipped", { reason: "archived" });
        if (!projectBoardSettings(db, projectId!).lanes.includes(projectLane)) return outcome("skipped", { reason: "laneUnavailable" });
        const current = db.query("SELECT lane FROM board_issues WHERE projectId=? AND issueId=?").get(projectId, id) as { lane: string } | null;
        if (current?.lane === projectLane) return outcome("unchanged", { from: projectLane });
        touch(id);
        const position = (db.query("SELECT COALESCE(MAX(position),0)+1 AS position FROM board_issues WHERE projectId=? AND lane=?").get(projectId, projectLane) as { position: number }).position;
        db.query(`INSERT INTO board_issues (projectId,issueId,lane,position) VALUES (?,?,?,?)
          ON CONFLICT(projectId,issueId) DO UPDATE SET lane=excluded.lane,position=excluded.position`).run(projectId, id, projectLane, position);
        return outcome("moved", { from: current?.lane ?? null });
      }
      function enter(source: AutomationSource, entries: BoardCard[]) {
        const moves: BoardProjectMove[] = [];
        for (const destination of source.settings.lanes) {
          const cohort = new Set(entries.filter((c) => c.lane === destination).map((c) => c.issueId));
          if (!cohort.size) continue;
          // Validation and normalization keep project-move actions off mirrored lanes.
          const targets = source.kind === "saved" ? source.mirrors?.get(destination) : undefined;
          const actions = source.settings.laneTriggers?.[destination] ?? [];
          for (const action of actions) {
            if (action.type === "moveRelated") {
              // The ACL-filtered graph includes body AND comment directives. Each
              // action sees earlier text changes; visited nodes bound cycles.
              const graph = dependencies.graph(user), queue = [...cohort], found = new Set(cohort);
              const seeds = queue.length;
              for (let i = 0; i < (action.transitive ? queue.length : seeds); i++) {
                const id = queue[i]!;
                const next = [...(action.relation !== "parents" ? graph.dependencies.get(id) ?? [] : []), ...(action.relation !== "children" ? graph.dependents.get(id) ?? [] : [])];
                for (const related of next) {
                  if (found.has(related)) continue;
                  found.add(related); queue.push(related);
                  if (found.size > 1000) fail(413, "Lane action exceeds 1000 related issues");
                }
              }
              for (const id of found) {
                if (source.kind === "project") moveProject(id, destination, source.id);
                else {
                  if (action.scope !== "project") { spend(); active(id, user, false); touch(id); source.moveCurrent!(id, destination); }
                  if (action.scope !== "current") moveProject(id, action.projectLane ?? laneLabel(source.settings, destination));
                }
                cohort.add(id);
              }
            } else if (action.type === "moveToProject") {
              for (const id of cohort) moveProject(id, action.lane);
            } else {
              for (const id of cohort) {
                spend();
                const row = active(id, user); touch(id);
                const time = issueEventTime(db, [id]);
                if (action.type === "close") db.query("UPDATE issues SET closedAt=?,closedById=?,closeReason='completed',duplicateOfId=NULL WHERE id=? AND closedAt IS NULL").run(time, user.id, id);
                else if (action.type === "reopen") db.query("UPDATE issues SET closedAt=NULL,closedById=NULL,closeReason=NULL,duplicateOfId=NULL WHERE id=? AND closedAt IS NOT NULL").run(id);
                else if (action.type === "comment") {
                  validateText(action.body, user);
                  const commentId = crypto.randomUUID();
                  db.query("INSERT INTO comments VALUES (?,?,?,?,?,?)").run(commentId, id, user.id, action.body, time, time);
                  syncIssueTaggedUsers(db, id); retainAttachmentReferences(db, id, [action.body]);
                  recordHistory(db, id, user.id, "commented", [{ field: "comment", before: null, after: action.body }], time);
                  events.push({ type: "comment.created", issueId: id, actorId: user.id, commentId });
                } else if (action.type === "addTags" || action.type === "removeTags") {
                  const body = action.type === "addTags" ? appendIssueLabels(row.body, row.title, action.tags) : removeAutomationTags(row.body, action.tags);
                  const labels = extractIssueLabels(body);
                  if (!body.trim() || body.length > ISSUE_BODY_MAX_LENGTH || labels.length > 30 || labels.some((l) => l.length > 50)) fail(400, "Lane action exceeds issue body or tag limits");
                  if (body !== row.body) {
                    db.query("UPDATE issues SET body=?,title=?,labels=? WHERE id=?").run(body, deriveIssueTitle(body), JSON.stringify(labels), id);
                    syncIssueTaggedUsers(db, id); retainAttachmentReferences(db, id, [row.body, body]);
                  }
                }
              }
            }
          }
          // After the actions: related issues moved into this lane on the saved board
          // entered it too, so they follow to their project boards like direct moves.
          if (targets) for (const id of cohort) moves.push(mirror(id, destination, targets));
        }
        return moves;
      }
      const result = mutate({ touch, enter });
      const afterBoards = new Map(), time = issueEventTime(db, [...snapshots.keys()]);
      for (const [id, before] of snapshots) {
        recordIssueChange(db, id, user.id, before, time, trackOrder, afterBoards);
        const after = issueSnapshot(db, id, afterBoards)!;
        if (!before) {
          events.push({ type: "issue.created", issueId: id, actorId: user.id });
          if (after.state === "closed") events.push({ type: "issue.closed", issueId: id, actorId: user.id });
        }
        else {
          if (before.body !== after.body || before.state !== after.state || before.projectId !== after.projectId) events.push({ type: "issue.updated", issueId: id, actorId: user.id });
          if (before.state !== after.state && after.state === "closed") events.push({ type: "issue.closed", issueId: id, actorId: user.id });
          if (before.state === "closed" && after.state === "open") events.push({ type: "issue.reopened", issueId: id, actorId: user.id });
        }
        if ((before?.lane ?? null) !== after.lane || before?.lane != null && before.projectId !== after.projectId || trackOrder && JSON.stringify(before?.boardOrder) !== JSON.stringify(after.boardOrder)) events.push({ type: "card.moved", issueId: id, actorId: user.id });
      }
      return result;
    }).immediate());
    events.forEach(emit);
    return result;
  }
  return { transaction, validateConfig, validateText };
}
export type BoardAutomation = ReturnType<typeof boardAutomation>;
