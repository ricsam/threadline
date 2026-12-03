import type { Database } from "bun:sqlite";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "./api-access";
import { issueAccessParams, projectAccess, visibleIssueSql } from "./project-access";
import type { User } from "../shared/types";
import { STATISTICS_DAYS, STATISTICS_PERIODS, type StatisticsDays, type StatisticsPeriod, type StatisticsRank, type StatisticsProject, type WorkspaceStatistics } from "../shared/statistics";

const DAY = 86400000;

/** UTC Gregorian boundaries; end is exclusive, including now for live ranges. */
function statisticsRange(selection: StatisticsDays | StatisticsPeriod, now: Date) {
  const cutoff = new Date(now.getTime() + 1).toISOString();
  const today = new Date(now.toISOString().slice(0, 10));
  let start = new Date(today), end = cutoff;
  if (typeof selection === 'number') {
    start.setUTCDate(start.getUTCDate() - selection + 1);
  } else {
    const previous = selection.startsWith('last-');
    const unit = selection.replace(/^(current|last)-/, '');
    if (unit === 'week') {
      start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
      if (previous) {
        end = start.toISOString();
        start.setUTCDate(start.getUTCDate() - 7);
      }
    } else {
      const months = unit === 'month' ? 1 : unit === 'quarter' ? 3 : unit === 'half-year' ? 6 : 12;
      start.setUTCDate(1);
      start.setUTCMonth(Math.floor(start.getUTCMonth() / months) * months);
      if (previous) {
        end = start.toISOString();
        start.setUTCMonth(start.getUTCMonth() - months);
      }
    }
  }
  const startDate = start.toISOString().slice(0, 10);
  const endDate = new Date(Date.parse(end) - 1).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(endDate) - start.getTime()) / DAY) + 1;
  return { start: start.toISOString(), end, cutoff, startDate, endDate, days };
}
/** All aggregates share a deferred, read-only snapshot. Only aggregate rows leave SQLite. */
export function workspaceStatistics(db: Database, user: User, selection: StatisticsDays | StatisticsPeriod, now = new Date(), projectId?: string | null): WorkspaceStatistics {
  return db.transaction(() => {
    // Undefined means all projects; null means unlinked issues. Never broaden an
    // unknown, foreign-workspace or inaccessible project into workspace totals.
    if (typeof projectId === 'string') projectAccess(db).requireRead(projectId, user);
    const generatedAt = now.toISOString();
    // The selected activity window must not turn current population/boards into
    // historical snapshots. Keep the visibility cutoff at now, independently.
    const { start, end, cutoff, startDate, endDate, days } = statisticsRange(selection, now);
    // Filter before joining history, mentions, labels or boards. Never select bodies.
    // Related issueId columns are TEXT: preserve matching affinity in the CTE so
    // SQLite can use their indexes rather than repeatedly scanning histories.
    const cte = `WITH cutoff(value) AS (VALUES (?)), visible AS MATERIALIZED (
      SELECT CAST(i.id AS TEXT) AS id,i.authorId,i.createdAt,i.closedAt,i.closedById,i.projectId,i.labels
      FROM issues i WHERE i.isDraft=0 AND i.createdAt<(SELECT value FROM cutoff) AND ${visibleIssueSql}${projectId === undefined ? '' : ' AND i.projectId IS ?'}
    ), transitions AS MATERIALIZED (
      SELECT h.issueId,h.actorId,h.createdAt,h.id,
        json_extract(j.value,'$.before') AS beforeState,json_extract(j.value,'$.after') AS afterState
      FROM visible i JOIN issue_history h ON h.issueId=i.id JOIN json_each(h.changes) j
      WHERE h.action='updated' AND json_extract(j.value,'$.field')='state'
        AND ((json_extract(j.value,'$.before')='open' AND json_extract(j.value,'$.after')='closed')
          OR (json_extract(j.value,'$.before')='closed' AND json_extract(j.value,'$.after')='open'))
    ), recorded_closes AS MATERIALIZED (
      SELECT issueId,MAX(createdAt) AS latest FROM transitions WHERE afterState='closed' GROUP BY issueId
    ), events AS MATERIALIZED (
      SELECT * FROM transitions WHERE createdAt<(SELECT value FROM cutoff)
      UNION ALL
      SELECT i.id,i.closedById,i.closedAt,0,'open','closed' FROM visible i
      LEFT JOIN recorded_closes r ON r.issueId=i.id
      WHERE i.closedAt IS NOT NULL AND i.closedAt<(SELECT value FROM cutoff)
        AND (r.latest IS NULL OR r.latest<i.closedAt)
    ), period AS (SELECT * FROM events WHERE createdAt>=? AND createdAt<?),
    recent AS (SELECT * FROM visible WHERE createdAt>=? AND createdAt<?)`;
    const params = [cutoff, ...issueAccessParams(user), ...(projectId === undefined ? [] : [projectId]), start, end, start, end];
    const one = <T>(sql: string, extra: (string | number)[] = []) => db.query(`${cte} ${sql}`).get(...params, ...extra) as T;
    const all = <T>(sql: string, extra: (string | number)[] = []) => db.query(`${cte} ${sql}`).all(...params, ...extra) as T[];
    // One ordered pass over lifecycle events, not days × issues correlated lookups.
    // Birth contributes the earliest known state; each later event contributes a
    // state delta. Clamp older deltas to the first day to supply its baseline.
    const totals = all<{ date: string; openDelta: number; closedDelta: number }>(`, ordered AS MATERIALIZED (
      SELECT e.*,ROW_NUMBER() OVER (PARTITION BY issueId ORDER BY createdAt,id) AS n,
        LAG(afterState) OVER (PARTITION BY issueId ORDER BY createdAt,id) AS previous
      FROM events e
    ), deltas AS (
      SELECT i.createdAt,CASE WHEN COALESCE(o.beforeState,'open')='open' THEN 1 ELSE 0 END AS o,
        CASE WHEN o.beforeState='closed' THEN 1 ELSE 0 END AS c
      FROM visible i LEFT JOIN ordered o ON o.issueId=i.id AND o.n=1
      UNION ALL
      SELECT MAX(e.createdAt,i.createdAt),
        (e.afterState='open')-(COALESCE(e.previous,e.beforeState)='open'),
        (e.afterState='closed')-(COALESCE(e.previous,e.beforeState)='closed')
      FROM ordered e JOIN visible i ON i.id=e.issueId
    ) SELECT MAX(substr(createdAt,1,10),?) AS date,SUM(o) AS openDelta,SUM(c) AS closedDelta
      FROM deltas WHERE createdAt<? GROUP BY date ORDER BY date`, [startDate, end]);
    const activity = all<{ date: string; created: number; closed: number; reopened: number }>(`, activity AS (
      SELECT substr(createdAt,1,10) AS date,1 AS created,0 AS closed,0 AS reopened FROM recent
      UNION ALL SELECT substr(createdAt,1,10),0,afterState='closed',afterState='open' FROM period
    ) SELECT date,SUM(created) AS created,SUM(closed) AS closed,SUM(reopened) AS reopened FROM activity GROUP BY date`);
    const deltaByDate = new Map(totals.map(row => [row.date, row]));
    const activityByDate = new Map(activity.map(row => [row.date, row]));
    let openTotal = 0, closedTotal = 0;
    const daily: WorkspaceStatistics['daily'] = Array.from({ length: days }, (_, n) => {
      const date = new Date(Date.parse(startDate) + n * DAY).toISOString().slice(0, 10);
      const delta = deltaByDate.get(date);
      openTotal += delta?.openDelta ?? 0; closedTotal += delta?.closedDelta ?? 0;
      return { date, created: 0, closed: 0, reopened: 0, ...activityByDate.get(date), openTotal, closedTotal };
    });
    const current = one<{ openNow: number; closedNow: number; contributors: number }>(`SELECT
      (SELECT COUNT(*) FROM visible WHERE closedAt IS NULL OR closedAt>=(SELECT value FROM cutoff)) AS openNow,
      (SELECT COUNT(*) FROM visible WHERE closedAt<(SELECT value FROM cutoff)) AS closedNow,
      (SELECT COUNT(DISTINCT id) FROM (SELECT authorId AS id FROM recent UNION SELECT actorId FROM period)) AS contributors`);
    const creatorRows = `SELECT authorId AS id,COUNT(*) AS count FROM recent GROUP BY authorId`;
    const closerRows = `SELECT actorId AS id,COUNT(DISTINCT issueId) AS count FROM period WHERE afterState='closed' GROUP BY actorId`;
    const taggedRows = `SELECT t.userId AS id,COUNT(DISTINCT i.id) AS count FROM recent i JOIN issue_tagged_users t ON t.issueId=i.id GROUP BY t.userId`;
    const ranks = (rows: string) => all<StatisticsRank>(`SELECT u.id,u.name,r.count FROM (${rows}) r JOIN users u ON u.id=r.id WHERE r.count>0 ORDER BY r.count DESC,u.name COLLATE BINARY,u.id LIMIT 10`);
    const personalCount = (rows: string) => one<{ count: number }>(`SELECT COALESCE((SELECT count FROM (${rows}) WHERE id=?),0) AS count`, [user.id]).count;
    return {
      days, period: typeof selection === 'string' ? selection : null, startDate, endDate, generatedAt,
      summary: { ...current, created: daily.reduce((n, d) => n + d.created, 0), closed: daily.reduce((n, d) => n + d.closed, 0), reopened: daily.reduce((n, d) => n + d.reopened, 0), activeDays: daily.filter(d => d.created || d.closed || d.reopened).length },
      daily,
      leaderboards: {
        creators: ranks(creatorRows), closers: ranks(closerRows), tagged: ranks(taggedRows),
        tags: all<StatisticsRank>(`SELECT j.value AS id,j.value AS name,COUNT(DISTINCT i.id) AS count FROM recent i JOIN json_each(i.labels) j GROUP BY j.value ORDER BY count DESC,name COLLATE BINARY,id LIMIT 10`),
        projects: all<StatisticsProject>(`SELECT p.id,p.slug,p.name,COUNT(*) AS count,
          (SELECT COUNT(*) FROM visible v WHERE v.projectId=p.id AND (v.closedAt IS NULL OR v.closedAt>=(SELECT value FROM cutoff))) AS openCount
          FROM visible i JOIN projects p ON p.id=i.projectId
          JOIN board_issues b ON b.projectId=p.id AND b.issueId=i.id
          WHERE (i.closedAt IS NULL OR i.closedAt>=(SELECT value FROM cutoff)) AND p.archivedAt IS NULL AND b.lane='todo'
          GROUP BY p.id ORDER BY count DESC,p.name COLLATE BINARY,p.id LIMIT 10`),
      },
      personal: { created: personalCount(creatorRows), closed: personalCount(closerRows), tagged: personalCount(taggedRows) },
      historyNotice: "History describes currently visible published issues, not an immutable audit. Edits, deletions, current permissions, current tags and current project scope affect counts. Unrecorded older transitions are unavailable; legacy current closure dates are used when a matching recorded closure is missing. Historical totals infer the earliest known state where earlier history is missing.",
    };
  }).deferred();
}

export function registerStatistics(app: Hono<AppEnv>, db: Database) {
  app.get('/api/statistics', c => {
    const period = c.req.query('period');
    if (period !== undefined && (c.req.query('days') !== undefined || (c.req.queries('period')?.length ?? 0) > 1
      || !STATISTICS_PERIODS.some(option => option.value === period)))
      throw new HTTPException(400, { message: 'period must be one supported calendar period, without days' });
    const value = c.req.query('days') ?? '30';
    if (!(STATISTICS_DAYS as readonly number[]).some(day => String(day) === value) || (c.req.queries('days')?.length ?? 0) > 1)
      throw new HTTPException(400, { message: 'days must be 7, 30, 90 or 365' });
    const project = c.req.query('projectId');
    if (project !== undefined && (project.length === 0 || project.length > 100 || (c.req.queries('projectId')?.length ?? 0) > 1))
      throw new HTTPException(400, { message: 'projectId must be one project ID or none' });
    return c.json(workspaceStatistics(db, c.get('user'), period === undefined ? Number(value) as StatisticsDays : period as StatisticsPeriod, new Date(), project === 'none' ? null : project));
  });
}
