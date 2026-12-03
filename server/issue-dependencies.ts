import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "./api-access";
import { viewAccess, type ViewRow } from "./view-access";
import { visibleIssueSql, issueAccessParams, workspaceIdFor, projectAccess } from "./project-access";
import type { Issue, User } from "../shared/types";
import { type DependencyCanvasState, type DependencyCanvasResponse, type IssueDependencies } from "../shared/issue-dependencies";
import { CANVAS_ISSUE_LIMIT, CANVAS_ROOT_LIMIT } from "../shared/canvas-membership";
import { CANVAS_SIDE_ROLES, type CanvasSidesByIssue } from "../shared/canvas-sides";
import { markdownReferences } from "./markdown-references";
import { contentRevision } from "./content-revision";

// Fail explicitly rather than rendering a silently incomplete dependency graph.
export const DEPENDENCY_LIMITS = { issues: 10000, sources: 100000, characters: 20_000_000, edges: 50000, roots: CANVAS_ROOT_LIMIT, canvasIssues: CANVAS_ISSUE_LIMIT } as const;
function tooLarge(message: string): never { throw new HTTPException(413, { message }); }
type Row = { id: string; number: number; title: string; closedAt: string | null; projectId: string | null; authorId: string; archivedAt: string | null };
type Edge = { source: string; target: string };
export function dependencyService(db: Database, baseUrl: string) {
  const access = projectAccess(db);
  // Only parsing and workspace-wide raw edge extraction are cached on
  // content_revision; visibility, project metadata and authorization are
  // always evaluated fresh per caller.
  const numbers = (body: string, workspaceSlug: string) => markdownReferences(body, { baseUrl, workspaceSlug }).dependencies;
  const committed = new Map<string, { revision: number; edges: readonly Edge[] | null }>();
  let tentative: { key: string; edges: readonly Edge[] | null } | undefined;

  function buildWorkspaceEdges(workspaceId: string): readonly Edge[] | null {
    const rows = db.query(
      "SELECT CAST(id AS TEXT) AS id,number,body FROM issues WHERE workspaceId=? AND isDraft=0 ORDER BY id LIMIT ?",
    ).all(workspaceId, DEPENDENCY_LIMITS.issues + 1) as { id: string; number: number; body: string }[];
    if (rows.length > DEPENDENCY_LIMITS.issues) return null;
    const byNumber = new Map(rows.map((row) => [row.number, row.id]));
    const workspaceSlug = (db.query("SELECT slug FROM workspaces WHERE id=?").get(workspaceId) as { slug: string }).slug;
    const seen = new Map<string, Set<string>>();
    const edges: Edge[] = [];
    let characters = 0;
    const add = (source: string, body: string): boolean => {
      characters += body.length;
      if (characters > DEPENDENCY_LIMITS.characters) return false;
      for (const number of numbers(body, workspaceSlug)) {
        const target = byNumber.get(number);
        if (!target || target === source) continue;
        let targets = seen.get(source);
        if (!targets) { targets = new Set(); seen.set(source, targets); }
        if (targets.has(target)) continue;
        if (edges.length >= DEPENDENCY_LIMITS.edges) return false;
        targets.add(target);
        edges.push({ source, target });
      }
      return true;
    };
    for (const row of rows) if (!add(row.id, row.body)) return null;
    const comments = db.query(
      "SELECT CAST(c.issueId AS TEXT) AS issueId,c.body FROM comments c JOIN issues i ON i.id=c.issueId WHERE i.workspaceId=? AND i.isDraft=0 ORDER BY c.id LIMIT ?",
    ).all(workspaceId, DEPENDENCY_LIMITS.sources + 1) as { issueId: string; body: string }[];
    if (comments.length > DEPENDENCY_LIMITS.sources) return null;
    for (const comment of comments) if (!add(comment.issueId, comment.body)) return null;
    return edges;
  }

  function workspaceEdges(workspaceId: string, committedSnapshot: boolean): readonly Edge[] | null {
    const revision = contentRevision(db);
    const saved = committed.get(workspaceId);
    if (saved?.revision === revision) return saved.edges;
    if (committedSnapshot) {
      const edges = buildWorkspaceEdges(workspaceId);
      committed.set(workspaceId, { revision, edges });
      return edges;
    }
    if (!db.inTransaction) {
      const built = db.transaction(() => ({ revision: contentRevision(db), edges: buildWorkspaceEdges(workspaceId) }))();
      committed.set(workspaceId, built);
      return built.edges;
    }
    const key = JSON.stringify([workspaceId, revision, db.query("SELECT total_changes() AS changes").get(), db.query("PRAGMA data_version").get()]);
    if (tentative?.key === key) return tentative.edges;
    const edges = buildWorkspaceEdges(workspaceId);
    tentative = { key, edges };
    return edges;
  }

  function graphDirect(user: User) {
    const rows = db.query(`SELECT CAST(i.id AS TEXT) AS id,i.number,i.title,i.closedAt,i.body,i.projectId,i.authorId,p.archivedAt
      FROM issues i LEFT JOIN projects p ON p.id=i.projectId
      WHERE i.isDraft=0 AND ${visibleIssueSql} ORDER BY i.id LIMIT ?`)
      .all(...issueAccessParams(user), DEPENDENCY_LIMITS.issues + 1) as (Row & { body: string })[];
    if (rows.length > DEPENDENCY_LIMITS.issues) tooLarge(`Dependency graph exceeds ${DEPENDENCY_LIMITS.issues} visible issues`);
    const byId = new Map<string, Row>(rows.map(({ body: _body, ...row }) => [row.id, row]));
    const byNumber = new Map(rows.map((row) => [row.number, row.id]));
    const dependencies = new Map<string, Set<string>>();
    const dependents = new Map<string, Set<string>>();
    let edgeCount = 0, characters = 0;
    const add = (source: string, target: string) => {
      if (source === target || !byId.has(source) || !byId.has(target)) return;
      const targets = dependencies.get(source) ?? new Set<string>();
      if (targets.has(target)) return;
      if (++edgeCount > DEPENDENCY_LIMITS.edges) tooLarge(`Dependency graph exceeds ${DEPENDENCY_LIMITS.edges} edges`);
      targets.add(target); dependencies.set(source, targets);
      const sources = dependents.get(target) ?? new Set<string>();
      sources.add(source); dependents.set(target, sources);
    };
    const workspaceSlug = (db.query("SELECT slug FROM workspaces WHERE id=?").get(workspaceIdFor(user)) as { slug: string }).slug;
    const parse = (source: string, body: string) => {
      characters += body.length;
      if (characters > DEPENDENCY_LIMITS.characters) tooLarge(`Dependency graph sources exceed ${DEPENDENCY_LIMITS.characters} characters`);
      for (const number of numbers(body, workspaceSlug)) {
        const target = byNumber.get(number);
        if (target) add(source, target);
      }
    };
    for (const row of rows) parse(row.id, row.body);
    const comments = db.query(`SELECT CAST(c.issueId AS TEXT) AS issueId,c.body FROM comments c JOIN issues i ON i.id=c.issueId
      WHERE i.isDraft=0 AND ${visibleIssueSql} ORDER BY c.id LIMIT ?`)
      .all(...issueAccessParams(user), DEPENDENCY_LIMITS.sources + 1) as { issueId: string; body: string }[];
    if (comments.length > DEPENDENCY_LIMITS.sources) tooLarge(`Dependency graph exceeds ${DEPENDENCY_LIMITS.sources} comments`);
    for (const comment of comments) parse(comment.issueId, comment.body);
    return { byId, dependencies, dependents, user };
  }

  function graph(user: User, readOnlySnapshot = false) {
    const run = (committedSnapshot: boolean) => {
      const workspaceId = workspaceIdFor(user);
      const cachedEdges = workspaceEdges(workspaceId, committedSnapshot);
      // If the whole workspace exceeds global limits, evaluate against only the
      // caller's visible subset so restricted members keep exact visible limits.
      if (cachedEdges === null) return graphDirect(user);
      const rows = db.query(`SELECT CAST(i.id AS TEXT) AS id,i.number,i.title,i.closedAt,i.projectId,i.authorId,p.archivedAt
        FROM issues i LEFT JOIN projects p ON p.id=i.projectId
        WHERE i.isDraft=0 AND ${visibleIssueSql} ORDER BY i.id LIMIT ?`)
        .all(...issueAccessParams(user), DEPENDENCY_LIMITS.issues + 1) as Row[];
      if (rows.length > DEPENDENCY_LIMITS.issues) tooLarge(`Dependency graph exceeds ${DEPENDENCY_LIMITS.issues} visible issues`);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const dependencies = new Map<string, Set<string>>();
      const dependents = new Map<string, Set<string>>();
      for (const { source, target } of cachedEdges) {
        if (!byId.has(source) || !byId.has(target)) continue;
        let targets = dependencies.get(source);
        if (!targets) { targets = new Set(); dependencies.set(source, targets); }
        targets.add(target);
        let sources = dependents.get(target);
        if (!sources) { sources = new Set(); dependents.set(target, sources); }
        sources.add(source);
      }
      return { byId, dependencies, dependents, user };
    };
    return db.inTransaction ? run(readOnlySnapshot) : db.transaction(() => run(true))();
  }
  function describe(result: ReturnType<typeof graph>, id: string): IssueDependencies {
    const refs = (ids?: Set<string>) => [...(ids ?? [])].sort((a, b) => Number(a) - Number(b)).map((id) => {
      const row = result.byId.get(id)!;
      return { id, number: row.number, title: row.title, state: row.closedAt ? "closed" as const : "open" as const,
        projectId: row.projectId, access: !row.archivedAt && access.canWriteIssue(row, result.user) ? "full" as const : "read" as const };
    });
    return { dependencies: refs(result.dependencies.get(id)), dependents: refs(result.dependents.get(id)) };
  }
  return { graph, describe };
}

export function registerDependencyCanvas(app: Hono<AppEnv>, db: Database, service: ReturnType<typeof dependencyService>, issue: (id: string, user: User) => Issue) {
  const id = z.string().regex(/^[1-9]\d*$/).max(16).refine((value) => Number.isSafeInteger(Number(value)));
  const role = z.enum(CANVAS_SIDE_ROLES).optional();
  const schema = z.object({
    rootIds: z.array(id).max(DEPENDENCY_LIMITS.roots).refine((ids) => new Set(ids).size === ids.length),
    hiddenIds: z.array(id).max(DEPENDENCY_LIMITS.canvasIssues).refine((ids) => new Set(ids).size === ids.length).optional(),
    positions: z.record(id, z.object({ x: z.number().finite().min(-1e7).max(1e7), y: z.number().finite().min(-1e7).max(1e7) }).strict())
      .refine((positions) => Object.keys(positions).length <= DEPENDENCY_LIMITS.canvasIssues),
    // Arrow sides are layout like positions; older clients omit them.
    sides: z.record(id, z.object({ top: role, right: role, bottom: role, left: role }).strict())
      .refine((sides) => Object.keys(sides).length <= DEPENDENCY_LIMITS.canvasIssues).optional(),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
  }).strict();
  const access = viewAccess(db);
  const empty = (): DependencyCanvasState => ({ rootIds: [], hiddenIds: [], positions: {}, sides: {}, revision: 0 });
  function saved(row: ViewRow | null): DependencyCanvasState {
    return row ? { ...JSON.parse(row.config), revision: row.revision } : empty();
  }
  function resolve(user: User, viewId?: string, permission: "read" | "write" = "read"): ViewRow | null {
    access.member(user);
    if (viewId) return access.requireView(viewId, user, permission, "canvas");
    const row = db.query("SELECT id FROM views WHERE workspaceId=? AND legacyCanvasUserId=?")
      .get(workspaceIdFor(user), user.id) as { id: string } | null;
    return row ? access.requireView(row.id, user, permission, "canvas") : null;
  }
  function response(state: DependencyCanvasState, user: User): DependencyCanvasResponse {
    const graph = service.graph(user);
    const rootIds = state.rootIds.filter((id) => graph.byId.has(id));
    const roots = new Set(rootIds);
    const hiddenIds = state.hiddenIds.filter((id) => graph.byId.has(id) && !roots.has(id));
    const hidden = new Set(hiddenIds);
    const found = new Set(rootIds), queue = [...rootIds];
    for (let i = 0; i < queue.length; i++) {
      for (const target of graph.dependencies.get(queue[i]!) ?? []) {
        if (found.has(target)) continue;
        found.add(target); queue.push(target);
        if (found.size > DEPENDENCY_LIMITS.canvasIssues) tooLarge(`Canvas exceeds ${DEPENDENCY_LIMITS.canvasIssues} issues; remove roots to reduce its size`);
      }
    }
    // Hiding affects presentation only: traverse hidden nodes above so their
    // unhidden descendants remain reachable, and keep the existing graph bound.
    const displayed = queue.filter((id) => !hidden.has(id));
    const shown = ([id]: [string, unknown]) => found.has(id) && !hidden.has(id);
    const positions = Object.fromEntries(Object.entries(state.positions).filter(shown));
    const sides: CanvasSidesByIssue = Object.fromEntries(Object.entries(state.sides ?? {}).filter(shown));
    return {
      canvas: { rootIds, hiddenIds, positions, sides, revision: state.revision },
      issues: displayed.map((id) => issue(id, user)),
      edges: displayed.flatMap((source) => [...(graph.dependencies.get(source) ?? [])]
        .filter((target) => !hidden.has(target)).map((target) => ({ source, target }))),
    };
  }
  for (const path of ["/api/me/canvas", "/api/views/:id/canvas"]) {
    const unified = path.includes(":id");
    app.get(path, (c) => {
      const user = c.get("user");
      return c.json(db.transaction(() => response(saved(resolve(user, unified ? c.req.param("id") : undefined)), user))());
    });
    // Preview applies the same issue ACL and limits, without creating a view or
    // advancing revisions. Recheck membership after reading the request body.
    app.post(`${path}/preview`, async (c) => {
      const user = c.get("user"), viewId = unified ? c.req.param("id") : undefined;
      resolve(user, viewId);
      let raw: unknown;
      try { raw = await c.req.json(); } catch { throw new HTTPException(400, { message: "Invalid JSON" }); }
      const input = schema.parse(raw);
      return c.json(db.transaction(() => {
        const row = resolve(user, viewId);
        // Like saves, a draft without arrow sides keeps the saved ones.
        return response({ ...input, hiddenIds: input.hiddenIds ?? [], sides: input.sides ?? saved(row).sides }, user);
      })());
    });
    app.put(path, async (c) => {
      const user = c.get("user"), viewId = unified ? c.req.param("id") : undefined;
      resolve(user, viewId, "write");
      let raw: unknown;
      try { raw = await c.req.json(); } catch { throw new HTTPException(400, { message: "Invalid JSON" }); }
      const input = schema.parse(raw);
      const result = db.transaction(() => {
        let row = resolve(user, viewId, "write");
        const current = saved(row);
        if (current.revision !== input.revision) throw new HTTPException(409, { message: "Canvas changed; reload before saving" });
        const visible = service.graph(user).byId;
        const displayed = new Set(response(current, user).issues.map((issue) => issue.id));
        // Full visible-subset saves cannot erase other editors' inaccessible
        // roots, hidden nodes or coordinates. A readable issue may still be
        // unreachable through this editor's graph when its root is private.
        // Preserve those undisplayed coordinates too; incoming positions cannot
        // address them unless they become reachable in the edited graph.
        // Unreadable supplied IDs are ignored. A save without arrow sides keeps the
        // saved sides of displayed cards.
        const next = response({ ...input, hiddenIds: input.hiddenIds ?? current.hiddenIds, sides: input.sides ?? current.sides, revision: input.revision + 1 }, user);
        const filtered = next.canvas;
        const rootIds = [...current.rootIds.filter((id) => !visible.has(id)), ...filtered.rootIds];
        const hiddenIds = [...current.hiddenIds.filter((id) => !visible.has(id)), ...filtered.hiddenIds];
        const positions = { ...Object.fromEntries(Object.entries(current.positions).filter(([id]) => !displayed.has(id) || hiddenIds.includes(id))), ...filtered.positions };
        // Arrow sides of every card this editor saw, before or after the save, come
        // from the request alone, exactly as its draft showed them: removing a card
        // forgets its sides and restoring it starts from the default. Sides of cards
        // this editor never saw are kept.
        const shown = new Set(next.issues.map((issue) => issue.id));
        const sides: CanvasSidesByIssue = { ...Object.fromEntries(Object.entries(current.sides ?? {}).filter(([id]) => !displayed.has(id) && !shown.has(id))), ...filtered.sides };
        if (rootIds.length > DEPENDENCY_LIMITS.roots || hiddenIds.length > DEPENDENCY_LIMITS.canvasIssues || Object.keys(positions).length > DEPENDENCY_LIMITS.canvasIssues
          || Object.keys(sides).length > DEPENDENCY_LIMITS.canvasIssues)
          tooLarge("Canvas exceeds saved state limits");
        const config = { rootIds, hiddenIds, positions, sides };
        if (!row) row = access.create(user, { name: "Dependency canvas", kind: "canvas", visibility: "private", config, legacyCanvas: true });
        db.query("UPDATE views SET config=?,revision=?,updatedAt=? WHERE id=?")
          .run(JSON.stringify(config), filtered.revision, new Date().toISOString(), row.id);
        return response({ ...config, revision: filtered.revision }, user);
      }).immediate();
      return c.json(result);
    });
  }
}
