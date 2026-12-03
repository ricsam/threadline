import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import type { DeadlineConstraints, IssueDeadline } from "../shared/issue-deadlines";
import type { IssueReference, User } from "../shared/types";
import { issueAccessParams, visibleIssueSql, workspaceIdFor } from "./project-access";
import { DEPENDENCY_LIMITS } from "./issue-dependencies";
import { issueEventTime, recordHistory } from "./history";
import { markdownReferences } from "./markdown-references";
import { contentRevision } from "./content-revision";

type Row = IssueReference & { deadlineAt: string | null; isDraft: number };
type Bound = { at: string; id: string };
/** A workspace's deadline schedule: everything except who may see which issue. */
type Schedule = { rows: Row[]; byId: Map<string, Row>; ancestorBounds: Map<string, Bound[]>; descendantBounds: Map<string, Bound[]> };
const noDeadlines: Schedule = { rows: [], byId: new Map(), ancestorBounds: new Map(), descendantBounds: new Map() };
export class DeadlineConflict extends Error {
  constructor(public deadlineConstraints: DeadlineConstraints) { super("Deadline conflicts with the dependency schedule"); }
}

/** The schedule graph is workspace-wide, not ACL-filtered. Only references in
 * responses are filtered: a hidden intermediate node must not break a constraint. */
export function deadlineService(db: Database, baseUrl: string, emit: (id: string, actorId: string) => void) {
  // Every issue response carries its effective deadline, so the schedule is
  // read on almost every request. It depends only on issue and comment content
  // (and the workspace slug), which advances content_revision through triggers
  // for every writer; unrelated writes such as plugin state, sessions or API key
  // use keep a built schedule.
  const committed = new Map<string, { revision: number; value: Schedule }>();
  // Built from content that a still-open transaction wrote.
  let tentative: { key: string; value: Schedule } | undefined;
  function schedule(workspaceId: string): Schedule {
    const revision = contentRevision(db);
    const saved = committed.get(workspaceId);
    // Also valid inside a transaction: writing content advances the revision first.
    if (saved?.revision === revision) return saved.value;
    if (!db.inTransaction) {
      // One read snapshot for the revision and the content it describes.
      const built = db.transaction(() => ({ revision: contentRevision(db), value: buildSchedule(workspaceId) }))();
      committed.set(workspaceId, built);
      return built.value;
    }
    // Tentative content may still roll back, so it is never kept for later
    // transactions: total_changes() also counts rolled-back writes, so once any
    // content changes again this key cannot recur. data_version covers other
    // connections.
    const key = JSON.stringify([workspaceId, revision, db.query("SELECT total_changes() AS changes").get(), db.query("PRAGMA data_version").get()]);
    if (tentative?.key === key) return tentative.value;
    const value = buildSchedule(workspaceId);
    tentative = { key, value };
    return value;
  }
  function graphFromSchedule(sched: Schedule, user: User) {
    const { rows, byId, ancestorBounds, descendantBounds } = sched;
    // Whether the reader may see a referenced issue is checked against current
    // permissions on every use, never cached across requests.
    const readable = db.query(`SELECT 1 FROM issues i WHERE i.id=? AND ${visibleIssueSql}`);
    const readableCache = new Map<string, boolean>();
    const reference = (id: string): IssueReference | null => {
      const row = byId.get(id);
      if (!row) return null;
      let ok = readableCache.get(id);
      if (ok === undefined) {
        ok = !!readable.get(id, ...issueAccessParams(user));
        readableCache.set(id, ok);
      }
      return ok ? { id, number: row.number, title: row.title, state: row.state } : null;
    };
    const bound = (id: string, earliest: boolean): Bound | null =>
      (earliest ? ancestorBounds : descendantBounds).get(id)?.find((candidate) => candidate.id !== id) ?? null;
    const bounds = (id: string) => ({ min: bound(id, false), max: bound(id, true) });
    const constraints = (id: string): DeadlineConstraints => {
      const { min, max } = bounds(id);
      return { min: min && { at: min.at, issue: reference(min.id) }, max: max && { at: max.at, issue: reference(max.id) } };
    };
    const effective = (id: string): IssueDeadline | null => {
      const own = byId.get(id)?.deadlineAt;
      if (own) return { at: own, source: reference(id), inherited: false };
      const ancestor = bound(id, true);
      return ancestor ? { at: ancestor.at, source: reference(ancestor.id), inherited: true } : null;
    };
    const validate = () => {
      for (const row of rows) if (row.deadlineAt) {
        const max = bound(row.id, true);
        if (max && row.deadlineAt > max.at) throw new DeadlineConflict(constraints(row.id));
      }
    };
    return { rows, effective, constraints, validate };
  }
  function graph(user: User) {
    return graphFromSchedule(schedule(workspaceIdFor(user)), user);
  }
  function rawEffective(sched: Schedule, id: string): { at: string; sourceId: string; inherited: boolean } | null {
    const own = sched.byId.get(id)?.deadlineAt;
    if (own) return { at: own, sourceId: id, inherited: false };
    const ancestor = sched.ancestorBounds.get(id)?.find((candidate) => candidate.id !== id);
    return ancestor ? { at: ancestor.at, sourceId: ancestor.id, inherited: true } : null;
  }
  function buildSchedule(workspaceId: string): Schedule {
    if (!db.query("SELECT 1 FROM issues WHERE workspaceId=? AND deadlineAt IS NOT NULL LIMIT 1").get(workspaceId)) return noDeadlines;
    const rows = db.query(`SELECT CAST(id AS TEXT) AS id,number,title,CASE WHEN isDraft=1 THEN 'draft' WHEN closedAt IS NULL THEN 'open' ELSE 'closed' END AS state,deadlineAt,body,isDraft FROM issues WHERE workspaceId=? ORDER BY id LIMIT ?`)
      .all(workspaceId, DEPENDENCY_LIMITS.issues + 1) as (Row & { body: string })[];
    const large = () => { throw new HTTPException(413, { message: "Deadline dependency graph exceeds supported limits" }); };
    if (rows.length > DEPENDENCY_LIMITS.issues) large();
    const byNumber = new Map(rows.filter((r) => !r.isDraft).map((r) => [r.number, r.id]));
    const children = new Map<string, Set<string>>(), parents = new Map<string, Set<string>>();
    const slug = (db.query("SELECT slug FROM workspaces WHERE id=?").get(workspaceId) as { slug: string }).slug;
    let characters = 0, edges = 0;
    const parse = (id: string, body: string) => {
      characters += body.length;
      if (characters > DEPENDENCY_LIMITS.characters) large();
      for (const number of markdownReferences(body, { baseUrl, workspaceSlug: slug }).dependencies) {
        const child = byNumber.get(number);
        if (!child || child === id) continue;
        const targets = children.get(id) ?? new Set<string>();
        if (targets.has(child)) continue;
        if (++edges > DEPENDENCY_LIMITS.edges) large();
        targets.add(child); children.set(id, targets);
        const sources = parents.get(child) ?? new Set<string>(); sources.add(id); parents.set(child, sources);
      }
    };
    const hasDeadlines = rows.some((r) => r.deadlineAt !== null);
    for (const row of rows) if (hasDeadlines && !row.isDraft) parse(row.id, row.body);
    const comments = hasDeadlines ? db.query(`SELECT CAST(c.issueId AS TEXT) AS id,c.body FROM comments c JOIN issues i ON i.id=c.issueId WHERE i.workspaceId=? AND i.isDraft=0 LIMIT ?`)
      .all(workspaceId, DEPENDENCY_LIMITS.sources + 1) as { id: string; body: string }[] : [];
    if (comments.length > DEPENDENCY_LIMITS.sources) large();
    for (const row of comments) parse(row.id, row.body);
    // Propagate sources in deadline order, retaining only the best two distinct
    // sources per node. Two are sufficient to exclude the node's own deadline
    // in cycles. Each edge is visited at most twice, rather than BFS per issue.
    function propagate(links: Map<string, Set<string>>, earliest: boolean) {
      const result = new Map<string, Bound[]>();
      const sources = rows.filter((r) => r.deadlineAt && !r.isDraft).sort((a, b) =>
        (earliest ? a.deadlineAt!.localeCompare(b.deadlineAt!) : b.deadlineAt!.localeCompare(a.deadlineAt!)) || Number(a.id) - Number(b.id));
      for (const source of sources) {
        const queue = [source.id];
        for (let i = 0; i < queue.length; i++) {
          const id = queue[i]!, candidates = result.get(id) ?? [];
          if (candidates.length >= 2 || candidates.some((b) => b.id === source.id)) continue;
          candidates.push({ at: source.deadlineAt!, id: source.id }); result.set(id, candidates);
          for (const next of links.get(id) ?? []) queue.push(next);
        }
      }
      return result;
    }
    // Descendants' deadlines bound an issue from below, its ancestors' from above.
    const ancestorBounds = propagate(children, true), descendantBounds = propagate(parents, false);
    // Bodies were only needed for parsing; a kept schedule does not retain them.
    const kept: Row[] = rows.map(({ body: _body, ...row }) => row);
    return { rows: kept, byId: new Map(kept.map((r) => [r.id, r])), ancestorBounds, descendantBounds };
  }
  /** All writers call this inside their mutation boundary, including lane actions.
   * Validate the final graph before committing any content/history/plugin effects. */
  function transaction<T>(user: User, mutate: () => T): T {
    const changed: string[] = [];
    let result: T;
    try { result = db.transaction(() => {
      const workspaceId = workspaceIdFor(user);
      const revBefore = contentRevision(db);
      const beforeSchedule = schedule(workspaceId);
      const result = mutate();
      // Placement/order writes that leave issue/comment content and deadlines
      // untouched do not advance content_revision and cannot alter the schedule.
      if (contentRevision(db) === revBefore) return result;
      const afterSchedule = schedule(workspaceId);
      graphFromSchedule(afterSchedule, user).validate();
      const old = new Map(beforeSchedule.rows.map((r) => {
        const eff = rawEffective(beforeSchedule, r.id);
        return [r.id, { at: eff?.at ?? null, sourceId: eff?.sourceId ?? null, inherited: eff?.inherited ?? false, own: r.deadlineAt }];
      }));
      // Clearing the last deadline uses the fast-path graph, but previously
      // inherited issues still need their history/timestamps cleared. Issues
      // the mutation deleted have neither.
      const remaining = afterSchedule.rows.length ? null : new Set((db.query("SELECT CAST(id AS TEXT) AS id FROM issues WHERE workspaceId=?")
        .all(workspaceId) as { id: string }[]).map((row) => row.id));
      const afterRows = remaining === null ? afterSchedule.rows : beforeSchedule.rows.filter((row) => remaining.has(row.id)).map((row) => ({ ...row, deadlineAt: null }));
      const affected = afterRows.filter((row) => {
        const previous = old.get(row.id);
        const eff = rawEffective(afterSchedule, row.id);
        if (!previous) return eff !== null;
        return previous.own !== row.deadlineAt
          || previous.at !== (eff?.at ?? null)
          || previous.sourceId !== (eff?.sourceId ?? null)
          || previous.inherited !== (eff?.inherited ?? false);
      });
      const time = issueEventTime(db, affected.map((r) => r.id));
      for (const row of affected) {
        const previous = old.get(row.id), at = rawEffective(afterSchedule, row.id)?.at ?? null;
        {
          const changes = [];
          if ((previous?.own ?? null) !== row.deadlineAt) changes.push({ field: "deadlineAt" as const, before: previous?.own ?? null, after: row.deadlineAt });
          if ((previous?.at ?? null) !== at) changes.push({ field: "effectiveDeadline" as const, before: previous?.at ?? null, after: at });
          recordHistory(db, row.id, user.id, "updated", changes, time);
          // A same-instant source change still needs cache/event invalidation.
          if (!changes.length) db.query("UPDATE issues SET updatedAt=? WHERE id=?").run(time, row.id);
          changed.push(row.id);
        }
      }
      return result;
    }).immediate(); } catch (error) {
      // The rolled-back content's schedule can never be used again (see
      // schedule()); drop it rather than keep it until the next write.
      tentative = undefined;
      throw error;
    }
    for (const id of changed) emit(id, user.id);
    return result;
  }
  return { graph, transaction };
}
