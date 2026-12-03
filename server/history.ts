import type { Database } from "bun:sqlite";
import type { HistoryBoardPosition, HistoryIssueReference, IssueHistoryEntry, User } from "../shared/types";
import { orderedLanes } from "../shared/board";
import { accessParams, issueAccessParams, visibleIssueSql, visibleProjectSql } from "./project-access";
import { recordNotifications } from "./notifications";

type Reference = Extract<HistoryIssueReference, { id: string }>;
type Position = Extract<HistoryBoardPosition, { projectId: string }>;
type Snapshot = { closeReason: string | null; body: string; state: string; project: string | null; boardLane: string | null; projectId: string | null; lane: string | null; boardOrder: Position | null };
type BoardCache = Map<string, Map<string, Position>>;
export function issueReference(db: Database, issueId: string): Reference {
  const row = db.query("SELECT CAST(id AS TEXT) AS id,number,title FROM issues WHERE id=?").get(issueId) as Reference | null;
  if (!row) throw new Error("History target missing");
  return row;
}
export function issueSnapshot(db: Database, issueId: string, boards: BoardCache = new Map()): Snapshot | null {
  const row = db.query(`SELECT i.body,i.closedAt,i.closeReason,i.isDraft,i.projectId,p.name AS project,b.lane,pb.customLanes,pb.laneLabels
    FROM issues i LEFT JOIN projects p ON p.id=i.projectId
    LEFT JOIN board_issues b ON b.projectId=i.projectId AND b.issueId=CAST(i.id AS TEXT)
    LEFT JOIN project_boards pb ON pb.projectId=i.projectId WHERE i.id=?`).get(issueId) as
    { body: string; closeReason: string | null; closedAt: string | null; isDraft: number; projectId: string | null; project: string | null; lane: string | null; customLanes: string | null; laneLabels: string | null } | null;
  if (!row) return null;
  const definitions = orderedLanes(row.lane === null ? [] : [row.lane], JSON.parse(row.customLanes ?? "[]"), JSON.parse(row.laneLabels ?? "{}"));
  let boardOrder: Position | null = null;
  if (row.projectId && row.lane !== null) {
    if (!boards.has(row.projectId)) {
      const cards = db.query(`SELECT CAST(i.id AS TEXT) AS id,i.number,i.title,b.lane FROM board_issues b
        JOIN issues i ON i.id=b.issueId WHERE b.projectId=? ORDER BY b.position,i.number`).all(row.projectId) as (Reference & { lane: string })[];
      const lanes = new Map<string, Reference[]>();
      for (const { lane, ...ref } of cards) {
        if (!lanes.has(lane)) lanes.set(lane, []);
        lanes.get(lane)!.push(ref);
      }
      const positions = new Map<string, Position>();
      const labels = orderedLanes([...lanes.keys()], JSON.parse(row.customLanes ?? "[]"), JSON.parse(row.laneLabels ?? "{}"));
      for (const [lane, refs] of lanes) refs.forEach((ref, index) => positions.set(ref.id, {
        projectId: row.projectId!, projectName: row.project!, lane, laneLabel: labels.find((l) => l.value === lane)?.label ?? lane,
        index, previous: refs[index - 1] ?? null, next: refs[index + 1] ?? null,
      }));
      boards.set(row.projectId, positions);
    }
    boardOrder = boards.get(row.projectId)!.get(issueId) ?? null;
  }
  return { closeReason: row.closeReason, body: row.body, state: row.isDraft ? "draft" : row.closedAt ? "closed" : "open", project: row.project,
    projectId: row.projectId, lane: row.lane, boardOrder,
    boardLane: row.lane === null ? null : definitions.find((lane) => lane.value === row.lane)?.label ?? row.lane };
}
/** One event time for all affected issues, advancing even for writes in the same millisecond. */
export function issueEventTime(db: Database, issueIds: string[]): string {
  let time = Date.now();
  for (const id of new Set(issueIds)) {
    const row = db.query("SELECT updatedAt FROM issues WHERE id=?").get(id) as { updatedAt: string } | null;
    if (row) time = Math.max(time, Date.parse(row.updatedAt) + 1);
  }
  return new Date(time).toISOString();
}
/** Call inside the mutation's transaction. Empty diffs never touch the issue.
 * Every recorded event also notifies the issue's participants (see notifications.ts). */
export function recordHistory(db: Database, issueId: string, actorId: string,
  action: IssueHistoryEntry["action"], changes: IssueHistoryEntry["changes"], time = issueEventTime(db, [issueId])) {
  if (!changes.length) return;
  const { id } = db.query("INSERT INTO issue_history (issueId,actorId,createdAt,action,changes) VALUES (?,?,?,?,?) RETURNING id")
    .get(issueId, actorId, time, action, JSON.stringify(changes)) as { id: number };
  db.query("UPDATE issues SET updatedAt=? WHERE id=?").run(time, issueId);
  recordNotifications(db, { id, issueId: String(issueId), actorId, action, changes, createdAt: time });
}
export function recordIssueChange(db: Database, issueId: string, actorId: string, before: Snapshot | null,
  time = issueEventTime(db, [issueId]), trackOrder = false, boards: BoardCache = new Map()) {
  const after = issueSnapshot(db, issueId, boards);
  if (!after) throw new Error("History target missing");
  const changes: IssueHistoryEntry["changes"] = [];
  for (const field of ["body", "state", "project", "boardLane", "closeReason"] as const) {
    // Compare identities too: two distinct projects may have the same name.
    const identityChanged = field === "project" ? before?.projectId !== after.projectId
      : field === "boardLane" ? before?.lane !== after.lane : false;
    if ((before?.[field] ?? null) !== after[field] || (before && identityChanged))
      changes.push({ field, before: before?.[field] ?? null, after: after[field] });
  }
  const placementChanged = (before?.lane ?? null) !== after.lane ||
    (!!before?.boardOrder && before.projectId !== after.projectId);
  // Index/neighbors describe logical order, not storage positions. Only explicitly
  // selected cards are snapshotted, so renumbering never edits unrelated issues.
  const orderKey = (position: Position | null) => position && [position.projectId, position.lane, position.index,
    position.previous && "id" in position.previous ? position.previous.id : null,
    position.next && "id" in position.next ? position.next.id : null];
  if (placementChanged || (trackOrder && JSON.stringify(orderKey(before?.boardOrder ?? null)) !== JSON.stringify(orderKey(after.boardOrder))))
    changes.push({ field: "boardOrder", before: before?.boardOrder ?? null, after: after.boardOrder });
  recordHistory(db, issueId, actorId, before ? "updated" : "created", changes, time);
}
/** Snapshot and write under one immediate transaction; thrown mutations leave no events. */
export function withIssueHistory<T>(db: Database, actorId: string, issueIds: string[], mutate: (time: string) => T, trackOrder = false): T {
  return db.transaction(() => {
    const boards: BoardCache = new Map();
    const snapshots = new Map([...new Set(issueIds)].map((id) => [id, issueSnapshot(db, id, boards)]));
    const time = issueEventTime(db, issueIds);
    const result = mutate(time);
    const afterBoards: BoardCache = new Map();
    for (const [id, before] of snapshots) recordIssueChange(db, id, actorId, before, time, trackOrder, afterBoards);
    return result;
  }).immediate();
}
export function readHistory(db: Database, issueId: string, before: number | null, limit: number, user: User) {
  const rows = db.query(`SELECT * FROM issue_history WHERE issueId=? AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT ?`)
    .all(issueId, before, before, limit + 1) as (Omit<IssueHistoryEntry, "changes"> & { changes: string })[];
  // Relationships and ordering must not become a durable cross-project access bypass.
  const visible = new Map<string, boolean>();
  const reference = (ref: HistoryIssueReference | null): HistoryIssueReference | null => {
    if (!ref || "unavailable" in ref) return ref;
    if (!visible.has(ref.id)) visible.set(ref.id, !!db.query(`SELECT 1 FROM issues i WHERE i.id=? AND ${visibleIssueSql}`)
      .get(ref.id, ...issueAccessParams(user)));
    return visible.get(ref.id) ? ref : { unavailable: true };
  };
  const position = (value: HistoryBoardPosition | null): HistoryBoardPosition | null => {
    if (!value || "unavailable" in value) return value;
    if (!db.query(`SELECT 1 FROM projects p WHERE p.id=? AND ${visibleProjectSql}`).get(value.projectId, ...accessParams(user)))
      return { unavailable: true };
    return { ...value, previous: reference(value.previous), next: reference(value.next) };
  };
  return { history: rows.slice(0, limit).map((row) => ({ ...row, issueId: String(row.issueId),
    changes: (JSON.parse(row.changes) as IssueHistoryEntry["changes"]).map((change) => {
      if (change.field === "parent" || change.field === "subIssue") return { ...change, before: reference(change.before), after: reference(change.after) };
      if (change.field === "boardOrder") return { ...change, before: position(change.before), after: position(change.after) };
      return change;
    }),
  })), hasMore: rows.length > limit };
}
