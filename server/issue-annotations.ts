import type { Database } from "bun:sqlite";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { Issue, User } from "../shared/types";
import type { AppEnv } from "./api-access";
import {
  ANNOTATION_BODY_MAX_BYTES, ANNOTATIONS_PER_ISSUE_LIMIT, annotationNameProblem, parseAnnotationInput,
  type AnnotationFields, type IssueAnnotation, type IssueBadge,
} from "../shared/annotations";

type Row = Omit<IssueAnnotation, "value"> & { value: string | null };
type BadgeRow = IssueBadge & { issueId: string };
const columns = "source,key,kind,label,status,tone,url,description,value,createdById,createdAt,updatedById,updatedAt";
const badgeColumns = "source,key,label,status,tone,url,description";
const fail = (status: 400 | 404 | 409, message: string): never => { throw new HTTPException(status, { message }); };
const serialize = (row: Row): IssueAnnotation => ({ ...row, value: row.kind === "metadata" && row.value !== null ? JSON.parse(row.value) : null });
const badge = ({ source, key, label, status, tone, url, description }: IssueBadge): IssueBadge => ({ source, key, label, status, tone, url, description });

/**
 * Storage of issue annotations (migration 42). Authorization is the caller's:
 * reads follow the issue's read checks, writes its edit checks in an active project.
 * Annotations are not issue content, so writes change no issue timestamp or
 * history and trigger no notification or plugin hook.
 */
export function annotationService(db: Database) {
  /** One issue's annotations by source, then key; optionally of one source only. */
  function list(issueId: string, source?: string): IssueAnnotation[] {
    const rows = source === undefined
      ? db.query(`SELECT ${columns} FROM issue_annotations WHERE issueId=? ORDER BY source,key`).all(issueId)
      : db.query(`SELECT ${columns} FROM issue_annotations WHERE issueId=? AND source=? ORDER BY key`).all(issueId, source);
    return (rows as Row[]).map(serialize);
  }
  /** One issue's badges, as `Issue.badges` carries them. */
  function badges(issueId: string): IssueBadge[] {
    return (db.query(`SELECT ${badgeColumns} FROM issue_annotations WHERE issueId=? AND kind='badge' ORDER BY source,key`).all(issueId) as IssueBadge[]).map(badge);
  }
  /** The badges of a list of issues of one workspace in one query, keyed by issue ID.
   * The caller has authorized every issue; others are never returned. */
  function badgesBatch(issueIds: readonly string[], workspaceId: string): Map<string, IssueBadge[]> {
    const result = new Map<string, IssueBadge[]>();
    if (!issueIds.length) return result;
    const rows = (issueIds.length <= 200
      ? db.query(`SELECT CAST(issueId AS TEXT) AS issueId,${badgeColumns} FROM issue_annotations
          WHERE kind='badge' AND issueId IN (${issueIds.map(() => "?").join(",")}) ORDER BY issueId,source,key`).all(...issueIds)
      : db.query(`SELECT CAST(a.issueId AS TEXT) AS issueId,${badgeColumns.split(",").map((column) => `a.${column}`).join(",")}
          FROM issue_annotations a JOIN issues i ON i.id=a.issueId
          WHERE a.kind='badge' AND i.workspaceId=? ORDER BY a.issueId,a.source,a.key`).all(workspaceId)) as BadgeRow[];
    const wanted = new Set(issueIds);
    for (const row of rows) {
      if (!wanted.has(row.issueId)) continue;
      let list = result.get(row.issueId);
      if (!list) { list = []; result.set(row.issueId, list); }
      list.push(badge(row));
    }
    return result;
  }
  const read = (issueId: string, source: string, key: string) =>
    db.query(`SELECT ${columns} FROM issue_annotations WHERE issueId=? AND source=? AND key=?`).get(issueId, source, key) as Row | null;
  /**
   * Creates or replaces the annotation of `source` and `key`, inside the caller's
   * immediate transaction after its write checks. Rewriting what is stored already
   * changes nothing, not even updatedAt. A new annotation beyond an issue's limit
   * is refused (409); replacing one always works.
   */
  function set(issueId: string, source: string, key: string, fields: AnnotationFields, actorId: string): { annotation: IssueAnnotation; created: boolean } {
    const existing = read(issueId, source, key);
    const value = fields.kind === "metadata" ? JSON.stringify(fields.value) : null;
    const values = [fields.kind, fields.label, fields.status, fields.tone, fields.url, fields.description, value] as const;
    const time = new Date().toISOString();
    if (existing) {
      const stored = [existing.kind, existing.label, existing.status, existing.tone, existing.url, existing.description, existing.value];
      if (stored.every((item, index) => item === values[index])) return { annotation: serialize(existing), created: false };
      db.query(`UPDATE issue_annotations SET kind=?,label=?,status=?,tone=?,url=?,description=?,value=?,updatedById=?,updatedAt=?
        WHERE issueId=? AND source=? AND key=?`).run(...values, actorId, time, issueId, source, key);
    } else {
      const { count } = db.query("SELECT COUNT(*) AS count FROM issue_annotations WHERE issueId=?").get(issueId) as { count: number };
      if (count >= ANNOTATIONS_PER_ISSUE_LIMIT)
        fail(409, `An issue holds at most ${ANNOTATIONS_PER_ISSUE_LIMIT} annotations; remove one before adding another. Replacing an existing one (the same source and key) always works`);
      db.query(`INSERT INTO issue_annotations (issueId,source,key,kind,label,status,tone,url,description,value,createdById,createdAt,updatedById,updatedAt)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(issueId, source, key, ...values, actorId, time, actorId, time);
    }
    return { annotation: serialize(read(issueId, source, key)!), created: !existing };
  }
  /** Whether the annotation existed. */
  const remove = (issueId: string, source: string, key: string) =>
    db.query("DELETE FROM issue_annotations WHERE issueId=? AND source=? AND key=?").run(issueId, source, key).changes > 0;
  /** How many annotations of the source the issue had. */
  const removeSource = (issueId: string, source: string) =>
    db.query("DELETE FROM issue_annotations WHERE issueId=? AND source=?").run(issueId, source).changes;
  return { list, badges, badgesBatch, set, remove, removeSource };
}
export type AnnotationService = ReturnType<typeof annotationService>;

/**
 * The annotation routes. Workspace scope, CSRF/Origin checks and API-key scopes
 * apply as to every /api/issues route: reads need the read scope, writes the write
 * scope. `issue` and `activeIssue` are the app's issue read and write checks.
 */
export function registerIssueAnnotations(app: Hono<AppEnv>, options: {
  db: Database;
  annotations: AnnotationService;
  issue: (issueId: string, user: User) => Issue;
  activeIssue: (issueId: string, user: User) => Issue;
}) {
  const { db, annotations, issue, activeIssue } = options;
  const path = "/api/issues/:id/annotations";
  // Small bodies only: a metadata value is at most 4 KiB.
  app.use(`${path}/*`, bodyLimit({ maxSize: ANNOTATION_BODY_MAX_BYTES, onError: (c) => c.json({ error: "Request too large" }, 413) }));
  // Reading the body lets the body limit's error through, so a body sent without
  // a Content-Length that is too large answers 413 rather than Invalid JSON.
  const json = async (c: Context<AppEnv>) => {
    const text = await c.req.text();
    try { return JSON.parse(text) as unknown; } catch { return fail(400, "Invalid JSON"); }
  };
  const issueId = (c: Context<AppEnv>) => {
    const value = c.req.param("id") ?? "";
    return /^[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? value : fail(404, "Issue not found");
  };
  const name = (field: "source" | "key", value: string | undefined) => {
    const problem = annotationNameProblem(field, value);
    return problem ? fail(400, problem) : value!;
  };

  // Whoever can read the issue reads its annotations: the issue route's checks,
  // drafts only for their author.
  app.get(path, (c) => {
    const id = issueId(c), user = c.get("user");
    issue(id, user);
    const source = c.req.query("source");
    return c.json({ annotations: annotations.list(id, source === undefined ? undefined : name("source", source)) });
  });
  // Writes check the issue before reading the body and again in the write
  // transaction, so permission or archive changes meanwhile cannot race them.
  app.put(`${path}/:source/:key`, async (c) => {
    const id = issueId(c), user = c.get("user");
    activeIssue(id, user);
    const source = name("source", c.req.param("source")), key = name("key", c.req.param("key"));
    const parsed = parseAnnotationInput(await json(c), key);
    if ("error" in parsed) return fail(400, parsed.error);
    const result = db.transaction(() => {
      activeIssue(id, user);
      return annotations.set(id, source, key, parsed.fields, user.id);
    }).immediate();
    return c.json(result, result.created ? 201 : 200);
  });
  app.delete(`${path}/:source/:key`, (c) => {
    const id = issueId(c), user = c.get("user");
    activeIssue(id, user);
    const source = name("source", c.req.param("source")), key = name("key", c.req.param("key"));
    const removed = db.transaction(() => {
      activeIssue(id, user);
      return annotations.remove(id, source, key);
    }).immediate();
    if (!removed) fail(404, "Annotation not found");
    return c.json({ ok: true });
  });
  app.delete(`${path}/:source`, (c) => {
    const id = issueId(c), user = c.get("user");
    activeIssue(id, user);
    const source = name("source", c.req.param("source"));
    const removed = db.transaction(() => {
      activeIssue(id, user);
      return annotations.removeSource(id, source);
    }).immediate();
    return c.json({ removed });
  });
}
