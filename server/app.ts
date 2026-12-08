import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import {
  LANES,
  type BoardCard,
  type BoardSettings,
  type DependencyProgress,
  type User,
  type Issue,
  type Comment,
  type Project,
} from "../shared/types";
import {
  deriveIssueTitle,
  ISSUE_BODY_MAX_LENGTH,
  prependLegacyTitle,
  replaceLeadingTitle,
} from "../shared/issue-content";
import { appendIssueLabels, extractIssueLabels } from "../shared/labels";
import { isLabel } from "../shared/hashtag-matches";
import { moveLaneTo, orderedLanes } from "../shared/board";
import { openDatabase, syncIssueTaggedUsers, migrationWorkspaceOptions } from "./db";
import { appendIssueMentions, extractMentionUserIds, mentionPrefixProblem } from "../shared/mentions";
import { withIssueHistory, recordIssueChange, recordHistory, readHistory, issueSnapshot, issueEventTime } from "./history";
import { OidcService } from "./oidc";
import { securityHeaders } from "./security";
import { apiAccess, apiKeyAllows, authReturnTo, publicDevicePaths, type AppEnv } from "./api-access";
import { projectAccess, visibleProjectSql, visibleIssueSql, accessParams, issueAccessParams, workspaceIdFor } from "./project-access";
import { workspaceService, workspaceSlugField } from "./workspaces";
import { registerUserManagement } from "./user-management";
import { attachmentIds, canReadAttachment, retainAttachmentReferences } from "./attachments";
import { PluginService, PluginError, type PluginDefinition } from "./plugins";
import { EXTERNAL_LINKS_BATCH_LIMIT, type ExternalLinksBatch, type PluginEvent } from "../shared/plugins";
import { registerMcp } from "./mcp";
import { listSearchComments } from "./mcp-search-data";
import { ISSUE_SEARCH_MAX_LIMIT, searchWorkspaceIssues } from "./issue-search";
import { isLaneName } from "../shared/lane-names";
import { registerPersonalBoards, registerWorkspaceBoards } from "./personal-boards";
import { registerViews } from "./views";
import { registerStatistics } from "./statistics";
import { issueFiltersField } from "./issue-filters";
import { dependencyService, registerDependencyCanvas } from "./issue-dependencies";
import { extractDependencyNumbers } from "../shared/issue-dependencies";
import { addIssueDependencies, DependencyEditError, removeIssueDependencies } from "../shared/dependency-edits";
import { deadlineService, DeadlineConflict } from "./issue-deadlines";
import { backlinkService } from "./issue-backlinks";
import { boardAutomation, laneTriggersField } from "./board-automation";
import { notificationService } from "./notifications";
import { registerProjectRoles } from "./project-roles";
import { purgeIssues } from "./issue-deletion";
import { annotationService, registerIssueAnnotations } from "./issue-annotations";
import type { IssueBadge } from "../shared/annotations";
import { MAX_VOTE_DELTA, sortLaneByRank } from "../shared/issue-rank";

export interface AppOptions {
  dataDir?: string;
  baseUrl?: string;
  encryptionKey?: string;
  production?: boolean;
  allowInsecureOidc?: boolean;
  sessionTtlMs?: number;
  /** Initial v22 migration only; later starts never rename the legacy workspace. */
  migrationWorkspaceName?: string;
  migrationWorkspaceSlug?: string;
  /** Compiled definitions only; test fixtures may supply an isolated registry. */
  pluginDefinitions?: PluginDefinition[];
  /** How long linking an r5d session by ID waits for a new share to reach the feed (tests shorten it). */
  r5dShareWaitMs?: number;
}
type Env = AppEnv;
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const issueIdField = z.string().regex(/^[1-9][0-9]*$/).max(16)
  .refine((value) => Number.isSafeInteger(Number(value)));
const closeFields = z.object({
  reason: z.enum(["completed", "not_planned", "duplicate"]),
  duplicateOfId: issueIdField.optional(),
  comment: z.string().trim().min(1).max(100000).optional(),
}).strict();
const issueIdsField = z.array(issueIdField).min(1).max(1000)
  .refine((values) => new Set(values).size === values.length);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const fail = (
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429,
  message: string,
): never => {
  throw new HTTPException(status, { message });
};
const text = (max: number) => z.string().trim().min(1).max(max);
const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  password: z.string().min(12).max(1024),
});
const account = credentials.extend({ name: text(100) }).strict();
const labelField = z.string().max(50).refine(isLabel);
const issueFields = z
  .object({
    title: text(300).optional(),
    body: z.string().max(ISSUE_BODY_MAX_LENGTH),
    labels: z.array(labelField).max(30).default([]),
  })
  .strict();
const issueUpdateFields = issueFields
  .extend({
    state: z.enum(["open", "closed", "draft"]),
    projectId: text(100).nullable(),
    expectedUpdatedAt: z.iso.datetime(),
  })
  .partial();
// Metadata edits and lifecycle changes are separate actions; neither implicitly restores a project.
const projectRevisionField = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional();
const projectUpdateFields = z.union([
  z.object({ archived: z.boolean(), expectedRevision: projectRevisionField }).strict(),
  z.object({ name: text(100).optional(), description: z.string().max(10000).optional(), expectedRevision: projectRevisionField })
    .strict().refine((input) => input.name !== undefined || input.description !== undefined),
]);
const laneField = z.string().min(1).max(100);
const customLaneField = z.object({
  value: z.string().regex(/^custom_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
  // Existing definitions may have legacy numeric names; check new names against
  // current state inside the transaction rather than rejecting a full round-trip.
  label: z.string().min(1).max(60),
}).strict();
const boardFields = z
  .object({
    lanes: z
      .array(laneField)
      .min(1)
      .max(LANES.length + 30)
      .refine((values) => new Set(values).size === values.length),
    customLanes: z.array(customLaneField).max(30).optional(),
    laneTriggers: laneTriggersField.optional(),
    laneLabels: z.record(laneField, z.string().min(1).max(60))
      .refine((labels) => Object.keys(labels).length <= LANES.length + 30).optional(),
    deletedLanes: z.array(laneField).max(LANES.length + 30)
      .refine((values) => new Set(values).size === values.length).optional(),
  })
  .strict();
const projectSql = `SELECT p.*, MAX(i.updatedAt) AS lastIssueUpdatedAt, COUNT(i.id) AS issueCount,
  SUM(CASE WHEN i.closedAt IS NULL AND i.isDraft=0 AND EXISTS(SELECT 1 FROM board_issues b WHERE b.projectId=p.id AND b.issueId=CAST(i.id AS TEXT) AND b.lane!='done') THEN 1 ELSE 0 END) AS openCount
  FROM projects p LEFT JOIN issues i ON i.projectId=p.id AND ${visibleIssueSql}`;

export function createApp(options: AppOptions = {}) {
  const migrationWorkspace = migrationWorkspaceOptions({
    workspaceName: options.migrationWorkspaceName ?? process.env.MIGRATION_WORKSPACE_NAME,
    workspaceSlug: options.migrationWorkspaceSlug ?? process.env.MIGRATION_WORKSPACE_SLUG,
  });
  const production =
    options.production ?? process.env.NODE_ENV === "production";
  const baseUrl = new URL(
    options.baseUrl ?? process.env.BASE_URL ?? "http://localhost:3000",
  ).origin;
  if (production && !baseUrl.startsWith("https://"))
    throw new Error("Production BASE_URL must use HTTPS");
  const dataDir = resolve(options.dataDir ?? process.env.DATA_DIR ?? "data");
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const uploads = resolve(dataDir, "uploads");
  mkdirSync(uploads, { recursive: true, mode: 0o700 });
  const encodedKey =
    options.encryptionKey ?? process.env.SETTINGS_ENCRYPTION_KEY;
  let key: Buffer;
  if (encodedKey) {
    key = Buffer.from(encodedKey, "base64");
    if (key.length !== 32 || key.toString("base64") !== encodedKey)
      throw new Error(
        "SETTINGS_ENCRYPTION_KEY must be base64 encoded 32 bytes",
      );
  } else {
    if (production)
      throw new Error("SETTINGS_ENCRYPTION_KEY required in production");
    const keyPath = resolve(dataDir, ".settings-key");
    try {
      writeFileSync(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 });
    } catch (e: any) {
      if (e.code !== "EEXIST") throw e;
    }
    key = readFileSync(keyPath);
    if (key.length !== 32) throw new Error("Invalid persistent settings key");
  }
  const db = openDatabase(resolve(dataDir, "app.sqlite"), 42, migrationWorkspace);
  // Legacy clients and saved uploads omit scope. Resolve by stable migration ID,
  // never by a literal slug which an operator may customize before first upgrade.
  const legacyWorkspaceSlug = () => (db.query("SELECT slug FROM workspaces WHERE id='default'").get() as { slug: string }).slug;
  const access = projectAccess(db);
  const dependencies = dependencyService(db, baseUrl);
  const backlinks = backlinkService(db, baseUrl);
  const annotations = annotationService(db);
  const workspaces = workspaceService(db);
  const tokens = apiAccess(db);
  const notifications = notificationService(db, baseUrl, {
    // Inbox actions on a request are offered to whoever may decide it now, in the
    // project's own workspace (the inbox spans workspaces).
    canDecide: (projectId, user) => {
      const row = db.query("SELECT * FROM projects WHERE id=?").get(projectId) as Project | null;
      return !!row && access.canManageEditors(row, { ...user, workspaceId: row.workspaceId });
    },
  });
  const plugins = new PluginService(db, {
    plugins: options.pluginDefinitions,
    baseUrl,
    key,
    allowInsecureLocalhost: !production &&
      (options.allowInsecureOidc ?? process.env.ALLOW_INSECURE_OIDC === "true"),
    r5dShareWaitMs: options.r5dShareWaitMs,
  });
  // Hooks observe committed state, and neither synchronous nor asynchronous
  // plugin failures may turn a successful application mutation into an error.
  const emit = (event: PluginEvent) => {
    try {
      void Promise.resolve(plugins.emit(event)).catch(() => console.error("Plugin hook failed"));
    } catch {
      console.error("Plugin hook failed");
    }
  };
  const deadlines = deadlineService(db, baseUrl, (issueId, actorId) => emit({ type: "issue.updated", issueId, actorId }));
  const automation = boardAutomation(db, dependencies, emit, deadlines);
  const oidc = new OidcService(db, {
    baseUrl,
    key,
    allowInsecureLocalhost:
      !production &&
      (options.allowInsecureOidc ?? process.env.ALLOW_INSECURE_OIDC === "true"),
  });
  const app = new Hono<Env>();
  const cookieOptions = {
    httpOnly: true,
    sameSite: "Lax" as const,
    secure: baseUrl.startsWith("https:"),
    path: "/",
  };
  const ttl = options.sessionTtlMs ?? 7 * 86400000;
  const publicUser = (userId: string) =>
    db
      .query("SELECT id,name,email,role,createdAt FROM users WHERE id=?")
      .get(userId) as User | null;
  const session = (c: any, userId: string) => {
    const old = getCookie(c, "session");
    if (old) db.query("DELETE FROM sessions WHERE hash=?").run(hash(old));
    const token = randomBytes(32).toString("base64url");
    db.query("DELETE FROM sessions WHERE expires<=?").run(Date.now());
    db.query("INSERT INTO sessions VALUES (?,?,?)").run(
      hash(token),
      userId,
      Date.now() + ttl,
    );
    setCookie(c, "session", token, {
      ...cookieOptions,
      maxAge: Math.floor(ttl / 1000),
    });
  };
  const json = async (c: any) => {
    try {
      return await c.req.json();
    } catch {
      return fail(400, "Invalid JSON");
    }
  };
  const requireAdmin = (c: any) => {
    if (c.get("user").role !== "admin") fail(403, "Administrator required");
  };
  const visibleDuplicate = (targetId: string, user: User) => !!db.query(
    `SELECT 1 FROM issues i WHERE i.id=? AND i.isDraft=0 AND ${visibleIssueSql}`,
  ).get(targetId, ...issueAccessParams(user));
  const issueColumns = "i.id,i.number,i.workspaceId,i.projectId,i.title,i.body,i.labels,i.authorId,i.closedAt,i.closedById,i.closeReason,i.duplicateOfId,i.isDraft,i.rank,i.createdAt,i.updatedAt,i.deadlineAt";
  const serializeIssues = (rows: any[], user: User, projectId?: string): Issue[] => {
    if (!rows.length) return [];
    const workspaceId = workspaceIdFor(user);
    const workspaceSlug = user.workspaceSlug ?? legacyWorkspaceSlug();
    const issueIds = rows.map((row) => String(row.id));
    const accessCache = new Map<string | null, ReturnType<typeof access.level>>();
    const levelFor = (pid: string | null) => {
      let lvl = accessCache.get(pid);
      if (lvl === undefined) { lvl = access.level(pid, user); accessCache.set(pid, lvl); }
      return lvl;
    };
    const duplicateCache = new Map<string, boolean>();
    const isDuplicateVisible = (targetId: string) => {
      let ok = duplicateCache.get(targetId);
      if (ok === undefined) { ok = visibleDuplicate(targetId, user); duplicateCache.set(targetId, ok); }
      return ok;
    };
    const taggedRows = projectId
      ? db.query(`SELECT CAST(t.issueId AS TEXT) AS issueId,t.userId FROM issue_tagged_users t JOIN issues i ON i.id=t.issueId WHERE i.projectId=? AND ${visibleIssueSql} ORDER BY t.issueId,t.userId`)
          .all(projectId, ...issueAccessParams(user)) as { issueId: string; userId: string }[]
      : db.query(`SELECT CAST(t.issueId AS TEXT) AS issueId,t.userId FROM issue_tagged_users t JOIN issues i ON i.id=t.issueId WHERE ${visibleIssueSql} ORDER BY t.issueId,t.userId`)
          .all(...issueAccessParams(user)) as { issueId: string; userId: string }[];
    const taggedByIssue = new Map<string, string[]>();
    for (const row of taggedRows) {
      let list = taggedByIssue.get(row.issueId);
      if (!list) { list = []; taggedByIssue.set(row.issueId, list); }
      list.push(row.userId);
    }
    const commentRows = projectId
      ? db.query(`SELECT CAST(c.issueId AS TEXT) AS issueId,COUNT(*) AS count FROM comments c JOIN issues i ON i.id=c.issueId WHERE i.projectId=? AND ${visibleIssueSql} GROUP BY c.issueId`)
          .all(projectId, ...issueAccessParams(user)) as { issueId: string; count: number }[]
      : db.query(`SELECT CAST(c.issueId AS TEXT) AS issueId,COUNT(*) AS count FROM comments c JOIN issues i ON i.id=c.issueId WHERE ${visibleIssueSql} GROUP BY c.issueId`)
          .all(...issueAccessParams(user)) as { issueId: string; count: number }[];
    const commentsByIssue = new Map<string, number>(commentRows.map((row) => [row.issueId, row.count]));
    const linksByIssue = plugins.linksBatch(issueIds, workspaceId, user);
    const badgesByIssue = annotations.badgesBatch(issueIds, workspaceId);
    const deadlineGraph = deadlines.graph(user);
    return rows.map((row) => {
      const { isDraft, ...fields } = row;
      const issueId = String(row.id);
      return {
        ...fields,
        id: issueId,
        duplicateOfId: row.duplicateOfId != null && isDuplicateVisible(String(row.duplicateOfId)) ? String(row.duplicateOfId) : null,
        number: row.number,
        workspaceSlug,
        access: levelFor(row.projectId) === "full" || row.authorId === user.id ? "full" : "read",
        labels: JSON.parse(row.labels),
        taggedUserIds: taggedByIssue.get(issueId) ?? [],
        state: isDraft ? "draft" : row.closedAt ? "closed" : "open",
        externalLinks: linksByIssue.get(issueId) ?? [],
        badges: badgesByIssue.get(issueId) ?? [],
        deadline: deadlineGraph.effective(issueId),
        // Lists show discussion size without reading every issue's comments.
        commentCount: commentsByIssue.get(issueId) ?? 0,
      };
    });
  };
  const issue = (issueId: string | number, user: User): Issue => {
    const row = db
      .query(
        "SELECT id,number,workspaceId,projectId,title,body,labels,authorId,closedAt,closedById,closeReason,duplicateOfId,isDraft,rank,createdAt,updatedAt,deadlineAt FROM issues WHERE id=?",
      )
      .get(issueId) as any;
    if (!row || row.workspaceId !== workspaceIdFor(user) || (row.isDraft && row.authorId !== user.id)) return fail(404, "Issue not found");
    access.requireIssueRead(row, user);
    const { isDraft, ...fields } = row;
    return {
      ...fields,
      id: String(row.id),
      duplicateOfId: row.duplicateOfId != null && visibleDuplicate(String(row.duplicateOfId), user) ? String(row.duplicateOfId) : null,
      number: row.number,
      workspaceSlug: user.workspaceSlug ?? legacyWorkspaceSlug(),
      access: access.canWriteIssue(row, user) ? "full" : "read",
      labels: JSON.parse(row.labels),
      taggedUserIds: (db.query("SELECT userId FROM issue_tagged_users WHERE issueId=? ORDER BY userId").all(issueId) as { userId: string }[]).map((r) => r.userId),
      state: isDraft ? "draft" : row.closedAt ? "closed" : "open",
      externalLinks: plugins.links(String(row.id), user),
      badges: annotations.badges(String(row.id)),
      deadline: deadlines.graph(user).effective(String(row.id)),
      // Lists show discussion size without reading every issue's comments.
      commentCount: (db.query("SELECT COUNT(*) AS count FROM comments WHERE issueId=?").get(issueId) as { count: number }).count,
    };
  };
  const projectRecord = (slug: string, user: User) => {
    const row = db
      .query("SELECT id,slug,workspaceId,ownerId,archivedAt FROM projects WHERE slug=? AND workspaceId=?")
      .get(slug, workspaceIdFor(user)) as { id: string; slug: string; workspaceId: string; ownerId: string | null; archivedAt: string | null } | null;
    if (!row) return fail(404, "Project not found");
    access.requireRead(row.id, user);
    return row;
  };
  const project = (slug: string, user: User) => {
    const row = db
      .query(`${projectSql} WHERE p.slug=? AND p.workspaceId=? GROUP BY p.id`)
      .get(...issueAccessParams(user), slug, workspaceIdFor(user)) as Project | null;
    if (!row) return fail(404, "Project not found");
    access.requireRead(row.id, user);
    return access.serialize(row, user);
  };
  // Archived projects stay readable but reject content and board changes until restored.
  const activeProject = (slug: string, user: User) => {
    const p = projectRecord(slug, user);
    if (p.archivedAt) fail(409, "Project is archived");
    return p;
  };
  const requireActiveProjectId = (projectId: string, user: User) => {
    access.requireRead(projectId, user);
    const p = db.query("SELECT archivedAt FROM projects WHERE id=?").get(projectId) as { archivedAt: string | null } | null;
    if (!p) return fail(404, "Project not found");
    if (p.archivedAt) fail(409, "Project is archived");
  };
  const activeIssue = (issueId: string, user: User) => {
    const i = issue(issueId, user);
    access.requireIssueWrite(i, user);
    if (i.projectId !== null) requireActiveProjectId(i.projectId, user);
    return i;
  };
  const board = (projectId: string, user?: User): BoardSettings => {
    const row = db
      .query("SELECT lanes,customLanes,laneLabels,laneTriggers,defaultFilters FROM project_boards WHERE projectId=?")
      .get(projectId) as { lanes: string; customLanes: string; laneLabels: string; laneTriggers: string; defaultFilters: string | null } | null;
    const cards = db
      .query(
        `SELECT CAST(b.issueId AS TEXT) AS issueId,b.lane FROM board_issues b JOIN issues i ON i.id=b.issueId WHERE b.projectId=? AND i.isDraft=0 ${user ? `AND ${visibleIssueSql}` : ''} ORDER BY b.position,i.number`,
      )
      .all(projectId, ...(user ? issueAccessParams(user) : [])) as BoardCard[];
    const laneLabels: Record<string, string> = JSON.parse(row?.laneLabels ?? "{}");
    return {
      ...(Object.keys(laneLabels).length ? { laneLabels } : {}),
      laneTriggers: JSON.parse(row?.laneTriggers ?? "{}"),
      ...(row?.defaultFilters != null ? { defaultFilters: JSON.parse(row.defaultFilters) } : {}),
      lanes: row ? JSON.parse(row.lanes) : LANES.map((s) => s.value),
      customLanes: row ? JSON.parse(row.customLanes) : [],
      cards,
    };
  };
  // Board lanes behave like tags: open and closed published issues may be placed.
  const requireBoardIssue = (issueId: string, projectId: string, user: User) => {
    const row = db.query("SELECT authorId,isDraft FROM issues WHERE id=? AND projectId=?")
      .get(issueId, projectId) as { authorId: string; isDraft: number } | null;
    if (!row || !access.canReadIssue({ ...row, projectId }, user)) return fail(400, "Unknown project issue");
    access.requireIssueWrite({ ...row, projectId }, user);
    if (row.isDraft) {
      // Match nonexistent/foreign IDs so board probes cannot identify a draft.
      if (row.authorId !== user.id) return fail(400, "Unknown project issue");
      return fail(409, "Publish draft issue before adding it to the board");
    }
    return row;
  };
  const nextBoardPosition = (projectId: string, lane: string) =>
    (db.query("SELECT COALESCE(MAX(position),0)+1 AS position FROM board_issues WHERE projectId=? AND lane=?")
      .get(projectId, lane) as { position: number }).position;
  const requireVisibleLane = (projectId: string, lane: string) => {
    const state = board(projectId);
    if (![...LANES, ...state.customLanes].some((definition) => definition.value === lane))
      fail(400, "Unknown lane");
    if (!state.lanes.includes(lane)) fail(400, "Destination lane is hidden");
  };
  const bodyLabels = (body: string) => {
    const labels = extractIssueLabels(body);
    if (labels.length > 30 || labels.some((label) => label.length > 50))
      fail(400, "Use at most 30 tags, each at most 50 characters");
    return labels;
  };
  const workspaceUser = (userId: string, user: User) => {
    if (!db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceIdFor(user), userId))
      return fail(400, "Unknown workspace user");
    return publicUser(userId) ?? fail(400, "Unknown workspace user");
  };
  const validateMentions = (body: string, user: User) => {
    for (const userId of extractMentionUserIds(body)) workspaceUser(userId, user);
  };
  const validateAttachments = (body: string, user: User) => {
    // A guessed URL must never grant access by being pasted into a public issue.
    for (const attachmentId of attachmentIds(body))
      if (!canReadAttachment(db, attachmentId, user)) fail(404, "Attachment not found");
  };
  const limits = new Map<string, { count: number; expires: number }>();
  app.onError((err, c) => {
    if (err instanceof DeadlineConflict)
      return c.json({ error: err.message, deadlineConstraints: err.deadlineConstraints }, 409);
    if (err instanceof z.ZodError)
      return c.json({ error: "Invalid input" }, 400);
    if (err instanceof HTTPException)
      return c.json({ error: err.message }, err.status);
    if (err instanceof PluginError)
      return c.json({ error: err.message }, 400);
    if ((err as any).code?.startsWith("SQLITE_CONSTRAINT"))
      return c.json({ error: "Conflicting data" }, 409);
    return c.json({ error: "Request could not be completed" }, 500);
  });
  app.use("*", async (c, next) => {
    for (const [name, value] of Object.entries(securityHeaders))
      c.header(name, value);
    await next();
  });
  app.use("/api/auth/device/*", bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "Request too large" }, 413) }));
  app.use("/api/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    const path = c.req.path;
    const authorization = c.req.header("Authorization");
    const bearer = authorization !== undefined ? tokens.authenticate(authorization) : null;
    // An explicit invalid credential never falls back to a browser session.
    if (authorization !== undefined && !bearer)
      return c.json({ error: "Invalid or expired API key" }, 401);
    const publicDevice = publicDevicePaths.has(path) && c.req.method === "POST";
    const origin = c.req.header("Origin");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      (origin !== undefined ? origin !== baseUrl : !bearer && !publicDevice)
    ) return c.json({ error: "Invalid origin" }, 403);
    if (publicDevice && c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
      return c.json({ error: "Content-Type must be application/json" }, 400);
    const token = getCookie(c, "session");
    const row = token && (db.query("SELECT userId FROM sessions WHERE hash=? AND expires>?")
      .get(hash(token), Date.now()) as { userId: string } | undefined);
    const user = bearer ? publicUser(bearer.userId) : row ? publicUser(row.userId) : null;
    if (user) c.set("user", user);
    if (
      path.startsWith("/api/auth/") &&
      path !== "/api/auth/status" &&
      path !== "/api/auth/logout" &&
      path !== "/api/auth/device/token"
    ) {
      // Starts cannot consume login's budget. Reviews are account-scoped;
      // valid polling is paced by the device credential inside its handler.
      // Never infer a client IP from untrusted forwarding headers.
      const peer = c.env?.remoteAddress ?? "unknown";
      const ip = path === "/api/auth/device/code" ? `device-start:${peer}`
        : path.startsWith("/api/auth/device/") ? `device-review:${user ? `user:${user.id}` : `peer:${peer}`}`
        : `auth:${peer}`;
      const time = Date.now();
      for (const [k, v] of limits) if (v.expires <= time) limits.delete(k);
      if (!limits.has(ip)) {
        if (limits.size >= 10000)
          return c.json({ error: "Too many requests" }, 429);
        limits.set(ip, { count: 0, expires: time + 60000 });
      }
      if (++limits.get(ip)!.count > 20)
        return c.json({ error: "Too many requests" }, 429);
    }
    if (bearer) {
      if (!user) return c.json({ error: "Invalid or expired API key" }, 401);
      if (!apiKeyAllows(bearer.key, path, c.req.method))
        return c.json({ error: "API key does not allow this operation" }, 403);
      c.set("apiKey", bearer.key);
      tokens.touch(bearer.key);
    }
    const isPublic = [
      "/api/auth/status",
      "/api/auth/setup",
      "/api/auth/login",
      "/api/auth/oidc/login",
      "/api/auth/oidc/callback",
    ].includes(path);
    if (!isPublic && !publicDevice && !user)
      return c.json({ error: "Authentication required" }, 401);
    if (user && !isPublic && !publicDevice) {
      workspaces.acceptInvitations(user);
      const contentRoute = /^\/api\/(projects|issues|comments|uploads|plugins|users|statistics|workspace-boards|views)(\/|$)/.test(path)
        || /^\/api\/me\/(pinned-projects|favorite-projects|boards|canvas)(\/|$)/.test(path);
      if (contentRoute) {
        // Native attachment images cannot send a custom request header.
        const attachmentWorkspace = c.req.method === "GET" && path.startsWith("/api/uploads/") ? c.req.query("workspace") : undefined;
        const slug = workspaceSlugField.parse(c.req.header("X-Workspace-Slug") ?? attachmentWorkspace ?? legacyWorkspaceSlug());
        const workspace = workspaces.get(slug, user);
        c.set("user", { ...user, workspaceId: workspace.id, workspaceSlug: workspace.slug });
      }
    }
    await next();
  });
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: 11 * 1024 * 1024,
      onError: (c) => c.json({ error: "Request too large" }, 413),
    }),
  );
  tokens.register(app, baseUrl);
  workspaces.register(app);
  registerUserManagement(app, db, workspaces.get);
  registerPersonalBoards(app, db, json, automation);
  registerWorkspaceBoards(app, db, json, automation);
  registerViews(app, db, json, automation);
  registerStatistics(app, db);
  notifications.register(app, json);
  registerDependencyCanvas(app, db, dependencies, issue);
  registerIssueAnnotations(app, { db, annotations, issue, activeIssue });
  registerMcp(app, { tokens, baseUrl, publicUser, plugins });
  app.get("/healthz", (c) => c.json({ ok: true }));
  app.get("/readyz", (c) => {
    db.query("SELECT 1").get();
    return c.json({ ok: true });
  });
  app.get("/api/auth/status", (c) =>
    c.json({
      setupRequired: !db.query("SELECT 1 FROM users LIMIT 1").get(),
      user: c.get("user") ?? null,
      oidc: { enabled: oidc.settings().enabled, name: oidc.settings().name },
    }),
  );
  app.post("/api/auth/setup", async (c) => {
    const input = account.parse(await json(c));
    if (db.query("SELECT 1 FROM users LIMIT 1").get())
      return fail(409, "Setup already completed");
    const password = await Bun.password.hash(input.password, {
      algorithm: "argon2id",
    });
    const userId = id();
    db.transaction(() => {
      if (db.query("SELECT 1 FROM users LIMIT 1").get())
        fail(409, "Setup already completed");
      db.query("INSERT INTO users VALUES (?,?,?,?,?,?)").run(
        userId,
        input.name,
        input.email,
        "admin",
        now(),
        password,
      );
    }).immediate();
    session(c, userId);
    return c.json({ user: publicUser(userId)! });
  });
  const dummyPassword = Bun.password.hashSync(randomBytes(32).toString("hex"), {
    algorithm: "argon2id",
  });
  app.post("/api/auth/login", async (c) => {
    const input = credentials.parse(await json(c));
    const row = db
      .query("SELECT id,password FROM users WHERE email=?")
      .get(input.email) as { id: string; password: string | null } | null;
    const valid = await Bun.password.verify(
      input.password,
      row?.password ?? dummyPassword,
    );
    if (!valid || !row?.password) return fail(401, "Invalid email or password");
    session(c, row.id);
    return c.json({ user: publicUser(row.id)! });
  });
  app.post("/api/auth/logout", (c) => {
    const token = getCookie(c, "session");
    if (token) db.query("DELETE FROM sessions WHERE hash=?").run(hash(token));
    deleteCookie(c, "session", cookieOptions);
    return c.json({ ok: true });
  });
  app.get("/api/auth/oidc/login", async (c) => {
    try {
      if (!oidc.settings().enabled) return fail(400, "OIDC is disabled");
      const flow = await oidc.login();
      const token = randomBytes(32).toString("base64url");
      db.query("DELETE FROM oidc_flows WHERE expires<=?").run(Date.now());
      db.query("INSERT INTO oidc_flows VALUES (?,?,?,?,?)").run(
        hash(token),
        flow.state,
        flow.verifier,
        flow.nonce,
        Date.now() + 600000,
      );
      setCookie(c, "oidc_flow", token, { ...cookieOptions, maxAge: 600 });
      // An exact allowlist, never a user-controlled URL. Reset on every new flow.
      setCookie(c, "oidc_return", authReturnTo(c.req.query("returnTo")), { ...cookieOptions, maxAge: 600 });
      return c.redirect(flow.url);
    } catch {
      return c.json({ error: "Unable to start OIDC login" }, 400);
    }
  });
  app.get("/api/auth/oidc/callback", async (c) => {
    const token = getCookie(c, "oidc_flow");
    const returnTo = authReturnTo(getCookie(c, "oidc_return"));
    deleteCookie(c, "oidc_flow", cookieOptions);
    deleteCookie(c, "oidc_return", cookieOptions);
    const flow =
      token &&
      (db
        .query(
          "DELETE FROM oidc_flows WHERE hash=? AND expires>? RETURNING state,verifier,nonce",
        )
        .get(hash(token), Date.now()) as any);
    if (!flow) return fail(400, "Invalid OIDC session");
    try {
      const callbackUrl = new URL("/api/auth/oidc/callback", baseUrl);
      callbackUrl.search = new URL(c.req.url).search;
      const identity = await oidc.callback(callbackUrl, flow);
      const userId = db
        .transaction(() => {
          const existing = db
            .query("SELECT userId FROM identities WHERE issuer=? AND subject=?")
            .get(identity.issuer, identity.subject) as {
            userId: string;
          } | null;
          if (existing) {
            const current = publicUser(existing.userId)!;
            // Existing identity never silently links a different email account.
            if (current.email.toLowerCase() === identity.email.toLowerCase())
              db.query("INSERT INTO verified_account_emails VALUES (?,?) ON CONFLICT(userId) DO UPDATE SET email=excluded.email").run(current.id, identity.email);
            else db.query("DELETE FROM verified_account_emails WHERE userId=?").run(current.id);
            return existing.userId;
          }
          if (
            !oidc.settings().allowSignup ||
            !db.query("SELECT 1 FROM users LIMIT 1").get()
          )
            fail(403, "Signup disabled");
          // Email never links identities. A collision is rejected rather than taking over an account.
          const uid = id();
          db.query("INSERT INTO users VALUES (?,?,?,?,?,NULL)").run(
            uid,
            identity.name,
            identity.email,
            "member",
            now(),
          );
          db.query("INSERT INTO identities VALUES (?,?,?)").run(
            identity.issuer,
            identity.subject,
            uid,
          );
          db.query("INSERT INTO verified_account_emails VALUES (?,?)").run(uid, identity.email);
          return uid;
        })
        .immediate();
      session(c, userId);
      return c.redirect(returnTo);
    } catch {
      return c.json({ error: "OIDC login failed" }, 400);
    }
  });
  app.get("/api/users", (c) => {
    const user = c.get("user");
    const member = user.role === "admin" || db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceIdFor(user), user.id);
    if (!member) return fail(404, "Workspace not found");
    return c.json({ users: db.query(`SELECT u.id,u.name,u.email,u.role,u.createdAt FROM users u
      JOIN workspace_members m ON m.userId=u.id WHERE m.workspaceId=? ORDER BY u.name`).all(workspaceIdFor(user)) as User[] });
  });
  app.get("/api/admin/users", (c) => {
    requireAdmin(c);
    return c.json({ users: db.query("SELECT id,name,email,role,createdAt FROM users ORDER BY name").all() as User[] });
  });
  app.post("/api/admin/users", async (c) => {
    requireAdmin(c);
    const input = account.parse(await json(c));
    const password = await Bun.password.hash(input.password, {
      algorithm: "argon2id",
    });
    const uid = id();
    db.query("INSERT INTO users VALUES (?,?,?,?,?,?)").run(
      uid,
      input.name,
      input.email,
      "member",
      now(),
      password,
    );
    return c.json({ user: publicUser(uid)! });
  });
  app.get("/api/admin/oidc", (c) => {
    requireAdmin(c);
    return c.json(oidc.settings());
  });
  app.put("/api/admin/oidc", async (c) => {
    requireAdmin(c);
    const input = await json(c);
    try {
      return c.json(oidc.update(input));
    } catch {
      return c.json({ error: "Invalid OIDC settings" }, 400);
    }
  });
  // Plugins belong to workspaces. The workspace's owners and administrators
  // read their configuration; only administrators (of the workspace or the
  // instance) change it, and the authority is checked again before saving.
  const pluginAdministrator = (slug: string, userId: string) => {
    const user = publicUser(userId);
    if (!user) return fail(403, "Account no longer available");
    const workspace = workspaces.get(slug, user, true);
    if (!workspace.canAdminister) fail(403, "Workspace administrator required to change plugins");
    return { user, workspace };
  };
  app.get("/api/workspaces/:slug/plugins", (c) => {
    const workspace = workspaces.get(c.req.param("slug"), c.get("user"), true);
    return c.json({ plugins: plugins.settings(workspace.id) });
  });
  app.put("/api/workspaces/:slug/plugins/:id", async (c) => {
    const slug = c.req.param("slug"), userId = c.get("user").id;
    pluginAdministrator(slug, userId);
    const input = await json(c);
    const { user, workspace } = pluginAdministrator(slug, userId);
    return c.json({ plugin: await plugins.update(workspace.id, c.req.param("id"), input, user, () => { pluginAdministrator(slug, userId); }) });
  });
  // A code-host plugin's checks (GitHub, git-mcp), run now by its bound automation actor.
  app.post("/api/workspaces/:slug/plugins/:id/poll", async (c) => {
    const { user, workspace } = pluginAdministrator(c.req.param("slug"), c.get("user").id);
    return c.json(await plugins.poll(workspace.id, c.req.param("id"), user));
  });
  app.get("/api/plugins", (c) => {
    const user = c.get("user");
    // Like the member list, a workspace's integrations are for its members:
    // those it enabled for every member, or for this one.
    if (user.role !== "admin" && !db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceIdFor(user), user.id))
      return fail(404, "Workspace not found");
    return c.json({ plugins: plugins.publicSettings(user), baseUrl });
  });
  app.get("/api/issues/:id/external-links", (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    // Exactly the detail route's draft/project checks, including no admin
    // override for another person's draft. Never authorize by link ownership.
    const current = issue(canonical.data, c.get("user"));
    return c.json({ links: current.externalLinks ?? [] });
  });
  app.use("/api/issues/:id/r5d-links", bodyLimit({ maxSize: 8192, onError: (c) => c.json({ error: "Request too large" }, 413) }));
  app.get("/api/issues/:id/r5d-links", (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    issue(canonical.data, c.get("user"));
    const workspaceId = workspaceIdFor(c.get("user"));
    return c.json({ links: plugins.r5dManualLinks(workspaceId, canonical.data, c.get("user")), r5d: plugins.r5dService(workspaceId, c.get("user")) });
  });
  app.on(["POST", "DELETE"], "/api/issues/:id/r5d-links", async (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    // Check before reading the body and again immediately before writing, so
    // permission/archive changes during the asynchronous read cannot race it.
    activeIssue(canonical.data, c.get("user"));
    // A pasted team URL, or an r5d session ID (how agents link their own session).
    const input = z.union([
      z.object({ url: z.string().trim().min(1).max(4096) }).strict(),
      z.object({ sessionId: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/) }).strict(),
    ]).parse(await json(c));
    // A session shared moments ago reaches the team feed within seconds.
    const workspaceId = workspaceIdFor(c.get("user"));
    if (c.req.method === "POST" && "sessionId" in input) await plugins.waitForR5dSession(workspaceId, input.sessionId, c.get("user"));
    activeIssue(canonical.data, c.get("user"));
    return c.json({ links: plugins.changeR5dManualLink(workspaceId, canonical.data, input, c.req.method === "DELETE", c.get("user")), r5d: plugins.r5dService(workspaceId, c.get("user")) });
  });
  app.get("/api/projects", (c) =>
    c.json({
      projects: db
        .query(`${projectSql} WHERE ${visibleProjectSql} GROUP BY p.id ORDER BY p.createdAt,p.id`)
        .all(...issueAccessParams(c.get("user")), ...accessParams(c.get("user"))).map((row) => access.serialize(row as Project, c.get("user"))),
    }),
  );
  app.post("/api/projects", async (c) => {
    const input = z
      .object({
        name: text(100),
        slug: workspaceSlugField.optional(),
        description: z.string().max(10000).default(""),
      })
      .strict()
      .parse(await json(c));
    const slug = input.slug ?? (
      (input.name
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 70) || "project") +
      "-" +
      randomBytes(4).toString("hex"));
    db.transaction(() => {
      access.requireWrite(null, c.get("user"));
      const projectId = id();
      const workspaceId = workspaceIdFor(c.get("user"));
      // The creator owns a new project, when they are a member of its workspace.
      const ownerId = db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, c.get("user").id) ? c.get("user").id : null;
      db.query(
        "INSERT INTO projects (id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,?,?,?,?,?,?,?)",
      ).run(projectId, slug, input.name, input.description, now(), workspaceId, c.get("user").id, ownerId);
    }).immediate();
    return c.json({ project: project(slug, c.get("user")) });
  });
  app.get("/api/projects/:slug", (c) =>
    c.json({ project: project(c.req.param("slug"), c.get("user")) }),
  );
  registerProjectRoles(app, {
    db, access, json, project,
    current: (user) => ({ ...(publicUser(user.id) ?? fail(403, "Account no longer available")), workspaceId: user.workspaceId, workspaceSlug: user.workspaceSlug }),
  });
  app.patch("/api/projects/:slug", async (c) => {
    const p = project(c.req.param("slug"), c.get("user"));
    const input = projectUpdateFields.parse(await json(c));
    db.transaction(() => {
      access.requireWrite(p.id, c.get("user"));
      const latest = project(p.slug, c.get("user"));
      if (input.expectedRevision !== undefined && input.expectedRevision !== latest.revision)
        fail(409, "Project changed since it was read; read it again before updating");
      if ("archived" in input) {
        // Conditional writes keep repeated archive requests idempotent.
        if (input.archived)
          db.query(
            "UPDATE projects SET archivedAt=?,archivedById=?,revision=revision+1 WHERE id=? AND archivedAt IS NULL",
          ).run(now(), c.get("user").id, p.id);
        else
          db.query(
            "UPDATE projects SET archivedAt=NULL,archivedById=NULL,revision=revision+1 WHERE id=? AND archivedAt IS NOT NULL",
          ).run(p.id);
      } else {
        activeProject(p.slug, c.get("user"));
        // Update only supplied fields. Slug, identity, creation history and children stay unchanged.
        const name = input.name ?? latest.name;
        const description = input.description ?? latest.description;
        if (name !== latest.name || description !== latest.description)
          db.query("UPDATE projects SET name=?,description=?,revision=revision+1 WHERE id=?")
            .run(name, description, p.id);
      }
    }).immediate();
    return c.json({ project: project(p.slug, c.get("user")) });
  });
  app.get("/api/projects/:slug/board", (c) =>
    c.json({ board: board(projectRecord(c.req.param("slug"), c.get("user")).id, c.get("user")) }),
  );
  app.get("/api/projects/:slug/board/dependency-progress", (c) => {
    const user = c.get("user"), p = projectRecord(c.req.param("slug"), user);
    // Count all visible prerequisites, independent of their board placement.
    const graph = dependencies.graph(user);
    const progress: Record<string, DependencyProgress> = {};
    for (const card of board(p.id, user).cards) {
      const targets = graph.dependencies.get(card.issueId);
      if (!targets?.size) continue;
      let closed = 0;
      for (const targetId of targets) if (graph.byId.get(targetId)?.closedAt) closed++;
      progress[card.issueId] = { total: targets.size, closed };
    }
    return c.json({ progress });
  });
  app.patch("/api/projects/:slug/board/default-filters", async (c) => {
    const user = c.get("user");
    const p = activeProject(c.req.param("slug"), user);
    access.requireManageLanes(p, user);
    const input = z.object({ filters: issueFiltersField(false).nullable() }).strict().parse(await json(c));
    db.transaction(() => {
      const current = activeProject(p.slug, user);
      access.requireManageLanes(current, user);
      db.query(`INSERT INTO project_boards (projectId,lanes,customLanes,defaultFilters) VALUES (?,?,?,?)
        ON CONFLICT(projectId) DO UPDATE SET defaultFilters=excluded.defaultFilters`)
        .run(p.id, JSON.stringify(LANES.map((lane) => lane.value)), "[]", input.filters === null ? null : JSON.stringify(input.filters));
    }).immediate();
    return c.json({ board: board(p.id, user) });
  });
  // Called inside an immediate transaction. Omission still hides lanes for old
  // clients; only explicit deletion removes their definitions and placements.
  const updateProjectBoard = (projectId: string, state: BoardSettings, input: z.infer<typeof boardFields>, actor: User) => {
    const actorId = actor.id;
    const deleted = new Set(input.deletedLanes ?? []);
    const oldDefinitions = [...LANES, ...state.customLanes];
    if ([...deleted].some((id) => !oldDefinitions.some((lane) => lane.value === id))) fail(400, "Unknown deleted lane");
    if (!input.lanes.length) fail(400, "Cannot remove the last lane");
    if (input.lanes.some((id) => deleted.has(id))) fail(400, "Deleted lane is still active");
    const customLanes = state.customLanes.filter((lane) => !deleted.has(lane.value));
    const seenIds = new Set<string>();
    for (const definition of input.customLanes ?? []) {
      if (seenIds.has(definition.value)) fail(400, "Duplicate custom lane");
      seenIds.add(definition.value);
      if (deleted.has(definition.value)) fail(400, "Deleted custom lane is still defined");
      const existing = customLanes.find((lane) => lane.value === definition.value);
      if (existing) {
        if (existing.label !== definition.label) fail(400, "Rename custom lanes using laneLabels");
      } else {
        if (!isLaneName(definition.label)) fail(400, "Lane names must start with a lowercase letter and use lowercase letters, digits and single hyphens");
        customLanes.push(definition);
      }
    }
    if (customLanes.length > 30) fail(400, "Too many custom lanes");
    const definitions = [...LANES, ...customLanes];
    const known = new Set(definitions.map((lane) => lane.value));
    const laneLabels = { ...(input.laneLabels ?? state.laneLabels) };
    if (Object.keys(laneLabels).some((id) => !oldDefinitions.some((lane) => lane.value === id) && !known.has(id)))
      fail(400, "Unknown lane label");
    for (const id of deleted) delete laneLabels[id];
    for (const [id, label] of Object.entries(laneLabels)) {
      if (label !== state.laneLabels?.[id] && !isLaneName(label))
        fail(400, "Lane names must start with a lowercase letter and use lowercase letters, digits and single hyphens");
    }
    if (input.lanes.some((id) => !known.has(id))) fail(400, "Unknown lane");
    // Include inactive templates: resetting a deleted builtin to its default
    // name must not introduce a collision with another lane's display name.
    const labels = definitions.map((lane) => (laneLabels[lane.value] ?? lane.label).toLowerCase());
    if (new Set(labels).size !== labels.length) fail(400, "Duplicate lane label");
    const laneTriggers = input.laneTriggers ?? Object.fromEntries(Object.entries(state.laneTriggers ?? {}).filter(([id]) => input.lanes.includes(id)));
    automation.validateConfig({ ...state, lanes: input.lanes, customLanes, laneLabels, laneTriggers }, actor, "project");
    const cards = (db.query(`SELECT CAST(b.issueId AS TEXT) AS issueId,b.lane FROM board_issues b
      JOIN issues i ON i.id=b.issueId WHERE b.projectId=? ORDER BY b.position,i.number`).all(projectId) as BoardCard[])
      .filter((card) => deleted.has(card.lane));
    const beforeBoards = new Map();
    const snapshots = new Map(cards.map((card) => [card.issueId, issueSnapshot(db, card.issueId, beforeBoards)]));
    const time = issueEventTime(db, cards.map((card) => card.issueId));
    db.query(`INSERT INTO project_boards (projectId,lanes,customLanes,laneLabels,laneTriggers) VALUES (?,?,?,?,?)
      ON CONFLICT(projectId) DO UPDATE SET lanes=excluded.lanes,customLanes=excluded.customLanes,laneLabels=excluded.laneLabels,laneTriggers=excluded.laneTriggers`)
      .run(projectId, JSON.stringify(input.lanes), JSON.stringify(customLanes), JSON.stringify(laneLabels), JSON.stringify(laneTriggers));
    let position = nextBoardPosition(projectId, input.lanes[0]!);
    for (const card of cards) {
      db.query("UPDATE board_issues SET lane=?,position=? WHERE projectId=? AND issueId=?")
        .run(input.lanes[0]!, position++, projectId, card.issueId);
    }
    // Capture the final order after every relocation, not an intermediate board.
    const afterBoards = new Map();
    for (const card of cards) recordIssueChange(db, card.issueId, actorId, snapshots.get(card.issueId)!, time, false, afterBoards);
    return cards.map((card) => card.issueId);
  };
  app.patch("/api/projects/:slug/board", async (c) => {
    const p = activeProject(c.req.param("slug"), c.get("user"));
    access.requireManageLanes(p, c.get("user"));
    const input = boardFields.parse(await json(c));
    const moved = db.transaction(() => {
      access.requireManageLanes(activeProject(p.slug, c.get("user")), c.get("user"));
      return updateProjectBoard(p.id, board(p.id), input, c.get("user"));
    }).immediate();
    for (const issueId of moved) emit({ type: "card.moved", issueId, actorId: c.get("user").id });
    return c.json({ board: board(p.id, c.get("user")) });
  });
  app.patch("/api/projects/:slug/board/lanes/:lane", async (c) => {
    const p = activeProject(c.req.param("slug"), c.get("user"));
    access.requireManageLanes(p, c.get("user"));
    const lane = c.req.param("lane");
    const { index, label } = z
      .object({ index: z.number().int().min(0).optional(), label: z.string().refine(isLaneName).optional() })
      .strict()
      .refine((input) => input.index !== undefined || input.label !== undefined)
      .parse(await json(c));
    db.transaction(() => {
      access.requireManageLanes(activeProject(p.slug, c.get("user")), c.get("user"));
      // Move within the current state so concurrent visibility changes are kept;
      // positions past the end place the lane last.
      const state = board(p.id);
      if (![...LANES, ...state.customLanes].some((definition) => definition.value === lane))
        fail(404, "Lane not found");
      if (index !== undefined && !state.lanes.includes(lane)) fail(400, "Lane is hidden");
      const laneLabels = { ...state.laneLabels };
      if (label !== undefined) {
        const definitions = [...LANES, ...state.customLanes];
        if (orderedLanes(definitions.map((definition) => definition.value), state.customLanes, laneLabels)
          .some((definition) => definition.value !== lane && definition.label.toLowerCase() === label.toLowerCase()))
          fail(400, "Duplicate lane label");
        if (definitions.find((definition) => definition.value === lane)!.label === label) delete laneLabels[lane];
        else laneLabels[lane] = label;
      }
      db.query(
        `INSERT INTO project_boards (projectId,lanes,customLanes,laneLabels) VALUES (?,?,?,?) ON CONFLICT(projectId) DO UPDATE SET lanes=excluded.lanes,laneLabels=excluded.laneLabels`,
      ).run(
        p.id,
        JSON.stringify(index === undefined ? state.lanes : moveLaneTo(state.lanes, lane, index)),
        JSON.stringify(state.customLanes),
        JSON.stringify(laneLabels),
      );
    }).immediate();
    return c.json({ board: board(p.id, c.get("user")) });
  });
  app.delete("/api/projects/:slug/board/lanes/:lane", (c) => {
    const p = activeProject(c.req.param("slug"), c.get("user"));
    access.requireManageLanes(p, c.get("user"));
    const lane = c.req.param("lane");
    const moved = db.transaction(() => {
      access.requireManageLanes(activeProject(p.slug, c.get("user")), c.get("user"));
      const state = board(p.id);
      if (![...LANES, ...state.customLanes].some((definition) => definition.value === lane))
        fail(404, "Lane not found");
      return updateProjectBoard(p.id, state, {
        lanes: state.lanes.filter((value) => value !== lane), deletedLanes: [lane],
      }, c.get("user"));
    }).immediate();
    for (const issueId of moved) emit({ type: "card.moved", issueId, actorId: c.get("user").id });
    return c.json({ board: board(p.id, c.get("user")) });
  });
  // Sort a lane's cards by rank, highest first; equal ranks keep their order.
  // Like any reorder, every card the caller can read must be one they may move.
  // Cards they cannot read keep their slots, so sorting neither fails on nor
  // reveals them. Moved cards record their new board position in history.
  app.post("/api/projects/:slug/board/lanes/:lane/sort", async (c) => {
    const user = c.get("user");
    const p = activeProject(c.req.param("slug"), user);
    const lane = c.req.param("lane");
    z.object({ by: z.literal("rank") }).strict().parse(await json(c));
    automation.transaction(user, [], (ctx) => {
      activeProject(p.slug, user);
      requireVisibleLane(p.id, lane);
      const cards = db.query(`SELECT CAST(b.issueId AS TEXT) AS issueId,b.lane,i.rank,i.authorId,i.isDraft FROM board_issues b
        JOIN issues i ON i.id=b.issueId WHERE b.projectId=? AND b.lane=? ORDER BY b.position,i.number`)
        .all(p.id, lane) as (BoardCard & { rank: number; authorId: string; isDraft: number })[];
      const ranks = new Map<string, number>();
      for (const card of cards) {
        const row = { projectId: p.id, authorId: card.authorId, isDraft: card.isDraft };
        // Drafts never show on project boards; like unreadable cards, they keep their slots.
        if (card.isDraft || !access.canReadIssue(row, user)) continue;
        if (!access.canWriteIssue(row, user)) fail(403, "Sorting a lane needs edit access to every issue in it");
        ranks.set(card.issueId, card.rank);
      }
      const sorted = sortLaneByRank(cards, lane, (issueId) => ranks.get(issueId));
      const moved = sorted.filter((card, index) => card.issueId !== cards[index]!.issueId);
      if (!moved.length) return;
      // Snapshot before writing, so history records each moved card's previous position.
      for (const card of moved) ctx.touch(card.issueId);
      sorted.forEach((card, index) => db.query("UPDATE board_issues SET position=? WHERE projectId=? AND issueId=? AND position!=?")
        .run(index + 1, p.id, card.issueId, index + 1));
    }, true);
    return c.json({ board: board(p.id, user) });
  });
  const historyTransaction = <T>(c: Context<Env>, ids: string[], mutate: (time: string) => T, trackOrder = false) => ({
    immediate: () => {
      const beforeBoards = new Map();
      const before = new Map([...new Set(ids)].map((id) => [id, issueSnapshot(db, id, beforeBoards)]));
      const actorId = c.get("user").id;
      const result = deadlines.transaction(c.get("user"), () => withIssueHistory(db, actorId, ids, mutate, trackOrder));
      // withIssueHistory has committed. Failed writes and no-ops emit nothing.
      const afterBoards = new Map();
      for (const [issueId, previous] of before) {
        const current = issueSnapshot(db, issueId, afterBoards);
        if (!current || !previous) continue;
        if (previous.body !== current.body || previous.state !== current.state || previous.projectId !== current.projectId)
          emit({ type: "issue.updated", issueId, actorId });
        if (previous.state !== current.state && current.state === "closed")
          emit({ type: "issue.closed", issueId, actorId });
        if (previous.state === "closed" && current.state === "open")
          emit({ type: "issue.reopened", issueId, actorId });
        if (previous.lane !== current.lane || (previous.lane !== null && previous.projectId !== current.projectId) ||
          (trackOrder && JSON.stringify(previous.boardOrder) !== JSON.stringify(current.boardOrder)))
          emit({ type: "card.moved", issueId, actorId });
      }
      return result;
    },
  });
  const pinnedProjects = (user: User, legacy = false) => ({ projectIds: (db.query(`SELECT f.projectId FROM favorite_projects f JOIN projects p ON p.id=f.projectId WHERE f.userId=? AND ${visibleProjectSql} ORDER BY ${legacy ? "f.projectId" : "f.position,f.projectId"}`)
    .all(user.id, ...accessParams(user)) as { projectId: string }[]).map((row) => row.projectId) });
  for (const resource of ["favorite-projects", "pinned-projects"] as const) {
    const legacy = resource === "favorite-projects";
    app.get(`/api/me/${resource}`, (c) => c.json(pinnedProjects(c.get("user"), legacy)));
    for (const method of ["put", "delete"] as const) app[method](`/api/me/${resource}/:projectId`, async (c) => {
      const projectId = c.req.param("projectId");
      const user = c.get("user");
      let beforeProjectId: string | null | undefined;
      if (method === "put" && !legacy) {
        const raw = await c.req.text();
        let body: unknown = {};
        if (raw.length) {
          try { body = JSON.parse(raw); } catch { fail(400, "Invalid JSON"); }
        }
        beforeProjectId = z.object({ beforeProjectId: z.string().min(1).max(200).nullable().optional() }).strict().parse(body).beforeProjectId;
      }
      const result = db.transaction(() => {
        access.requireRead(projectId, user);
        if (method === "delete") {
          db.query("DELETE FROM favorite_projects WHERE userId=? AND projectId=?").run(user.id, projectId);
        } else {
          // Include inaccessible/archived pins in the stored order; never discard
          // preferences merely because access is temporarily revoked.
          const ids = (db.query("SELECT projectId FROM favorite_projects WHERE userId=? ORDER BY position,projectId")
            .all(user.id) as { projectId: string }[]).map((row) => row.projectId);
          if (beforeProjectId !== undefined || !ids.includes(projectId)) {
            if (beforeProjectId != null) {
              if (beforeProjectId === projectId) fail(400, "Cannot move a project before itself");
              access.requireRead(beforeProjectId, user);
              if (!ids.includes(beforeProjectId)) fail(400, "Target project is not pinned");
            }
            const ordered = ids.filter((id) => id !== projectId);
            ordered.splice(beforeProjectId == null ? ordered.length : ordered.indexOf(beforeProjectId), 0, projectId);
            const save = db.query("INSERT INTO favorite_projects (userId,projectId,position) VALUES (?,?,?) ON CONFLICT(userId,projectId) DO UPDATE SET position=excluded.position");
            for (const [position, id] of ordered.entries()) save.run(user.id, id, position);
          }
        }
        return pinnedProjects(user, legacy);
      }).immediate();
      return c.json(result);
    });
  }
  const tagIssues = async (c: Context<Env>) => {
    const ids = z.array(z.string().uuid()).min(1).max(1000)
      .refine((values) => new Set(values).size === values.length);
    // Optional Markdown text such as "Implemented by:" puts one line naming
    // every user, in order, before them: see appendIssueMentions. Its length
    // and shape are checked, with explanations, by mentionPrefixProblem.
    const input = z.object({ issueIds: issueIdsField, userIds: ids, prefix: z.string().max(1000).optional() }).strict().parse(await json(c));
    const issues = historyTransaction(c, input.issueIds, (time) => {
      const slug = c.req.param("slug");
      const p = slug ? activeProject(slug, c.get("user")) : null;
      const users = input.userIds.map((userId) => workspaceUser(userId, c.get("user")));
      const problem = mentionPrefixProblem(input.prefix ?? "", users);
      if (problem) fail(400, problem);
      return input.issueIds.map((issueId) => {
        const current = activeIssue(issueId, c.get("user"));
        if (p && current.projectId !== p.id) fail(400, "Unknown project issue");
        const body = appendIssueMentions(current.body, current.title, users, input.prefix);
        if (body.length > ISSUE_BODY_MAX_LENGTH) fail(400, "Tagged issue exceeds body length limit");
        if (body !== current.body) {
          db.query("UPDATE issues SET body=?,labels=?,updatedAt=? WHERE id=?").run(body, JSON.stringify(bodyLabels(body)), time, issueId);
          syncIssueTaggedUsers(db, issueId);
        }
        return issue(issueId, c.get("user"));
      });
    }).immediate();
    return c.json({ issues: issues.map((row) => issue(row.id, c.get("user"))) });
  };
  app.post("/api/projects/:slug/issues/tag", tagIssues);
  app.post("/api/issues/tagged-users", tagIssues);
  const labelIssues = async (c: Context<Env>) => {
    const input = z.object({
      issueIds: issueIdsField,
      labels: z.array(labelField).min(1).max(30),
    }).strict().parse(await json(c));
    const issues = historyTransaction(c, input.issueIds, (time) => {
      const slug = c.req.param("slug");
      const p = slug ? activeProject(slug, c.get("user")) : null;
      return input.issueIds.map((issueId) => {
        const current = activeIssue(issueId, c.get("user"));
        if (p && current.projectId !== p.id) fail(400, "Unknown project issue");
        const body = appendIssueLabels(current.body, current.title, input.labels);
        if (body.length > ISSUE_BODY_MAX_LENGTH) fail(400, "Labeled issue exceeds body length limit");
        if (body !== current.body) {
          db.query("UPDATE issues SET body=?,labels=?,updatedAt=? WHERE id=?").run(body, JSON.stringify(bodyLabels(body)), time, issueId);
          syncIssueTaggedUsers(db, issueId);
        }
        return issue(issueId, c.get("user"));
      });
    }).immediate();
    return c.json({ issues: issues.map((row) => issue(row.id, c.get("user"))) });
  };
  app.post("/api/projects/:slug/issues/labels", labelIssues);
  app.post("/api/issues/labels", labelIssues);
  app.post("/api/issues/dependencies", async (c) => {
    const input = z.object({ issueIds: issueIdsField, dependencyIds: issueIdsField }).strict().parse(await json(c));
    const issues = historyTransaction(c, input.issueIds, (time) => {
      const user = c.get("user");
      const prerequisites = input.dependencyIds.map((id) => {
        // Read access is sufficient; an archived prerequisite stays usable.
        const prerequisite = issue(id, user);
        if (prerequisite.state === "draft") fail(400, "Dependencies require published issues");
        return prerequisite;
      });
      const prerequisiteIds = new Set(input.dependencyIds);
      const targets = input.issueIds.map((id) => {
        const current = activeIssue(id, user);
        if (current.state === "draft") fail(400, "Dependencies require published issues");
        if (prerequisiteIds.has(id)) fail(400, "An issue cannot depend on itself");
        return current;
      });
      const context = { baseUrl, workspaceSlug: user.workspaceSlug ?? legacyWorkspaceSlug() };
      const numbers = prerequisites.map((prerequisite) => prerequisite.number);
      for (const current of targets) {
        const commentNumbers = new Set<number>();
        for (const comment of db.query("SELECT body FROM comments WHERE issueId=?").all(current.id) as { body: string }[]) {
          for (const number of extractDependencyNumbers(comment.body, context)) commentNumbers.add(number);
        }
        const body = addIssueDependencies(current.body, current.title, numbers, context, commentNumbers);
        if (body.length > ISSUE_BODY_MAX_LENGTH) fail(400, "Issue dependencies exceed body length limit");
        if (body !== current.body) {
          db.query("UPDATE issues SET body=?,labels=?,updatedAt=? WHERE id=?").run(body, JSON.stringify(bodyLabels(body)), time, current.id);
          syncIssueTaggedUsers(db, current.id);
        }
      }
      return input.issueIds.map((id) => issue(id, user));
    }).immediate();
    return c.json({ issues: issues.map(row => issue(row.id, c.get("user"))) });
  });
  // The inverse of the route above, for individual edges: remove each prerequisite's
  // references from the dependent's directives, in its body and in every comment
  // that declares it. All of it changes, or nothing does.
  app.post("/api/issues/dependencies/remove", async (c) => {
    const edge = z.object({ issueId: issueIdField, dependencyId: issueIdField }).strict();
    const input = z.object({ edges: z.array(edge).min(1).max(1000) }).strict().parse(await json(c));
    const user = c.get("user");
    const issueIds = [...new Set(input.edges.map((item) => item.issueId))];
    const updatedComments: { issueId: string; commentId: string }[] = [];
    historyTransaction(c, issueIds, (time) => {
      const context = { baseUrl, workspaceSlug: user.workspaceSlug ?? legacyWorkspaceSlug() };
      const numbers = new Map<string, Set<number>>();
      for (const item of input.edges) {
        if (item.issueId === item.dependencyId) fail(400, "An issue cannot depend on itself");
        // Read access is sufficient: the prerequisite itself is never edited.
        const prerequisite = issue(item.dependencyId, user);
        if (prerequisite.state === "draft") fail(400, "Dependencies require published issues");
        numbers.set(item.issueId, (numbers.get(item.issueId) ?? new Set<number>()).add(prerequisite.number));
      }
      for (const [issueId, removed] of numbers) {
        const current = activeIssue(issueId, user);
        if (current.state === "draft") fail(400, "Dependencies require published issues");
        const edit = (markdown: string, title?: string) => {
          try { return removeIssueDependencies(markdown, removed, context, title); } catch (cause) {
            if (!(cause instanceof DependencyEditError)) throw cause;
            return fail(409, `${cause.message} from !${current.number}. Edit its Markdown instead.`);
          }
        };
        let changed = false;
        const body = edit(current.body, current.title);
        const comments = db.query("SELECT * FROM comments WHERE issueId=? ORDER BY createdAt,id").all(issueId) as Comment[];
        for (const comment of comments) {
          const declared = extractDependencyNumbers(comment.body, context).filter((number) => removed.has(number));
          if (!declared.length) continue;
          // Same rule as editing a comment directly.
          if (comment.authorId !== user.id && !access.canManageWorkspace(user))
            fail(409, `A comment by someone else on !${current.number} also declares ${declared.map((number) => `!${number}`).join(", ")}. Ask its author or a workspace administrator to edit that comment.`);
          const next = edit(comment.body);
          retainAttachmentReferences(db, issueId, [comment.body, next]);
          if (next.trim()) {
            db.query("UPDATE comments SET body=?,updatedAt=? WHERE id=?").run(next, time, comment.id);
            recordHistory(db, issueId, user.id, "comment_edited", [{ field: "comment", before: comment.body, after: next }], time);
            updatedComments.push({ issueId, commentId: comment.id });
          } else {
            // The comment held nothing but the directive.
            db.query("DELETE FROM comments WHERE id=?").run(comment.id);
            recordHistory(db, issueId, user.id, "comment_deleted", [{ field: "comment", before: comment.body, after: null }], time);
          }
          changed = true;
        }
        if (body !== current.body) {
          if (body.length > ISSUE_BODY_MAX_LENGTH) fail(400, "Issue dependencies exceed body length limit");
          retainAttachmentReferences(db, issueId, [current.body, body]);
          db.query("UPDATE issues SET body=?,labels=?,updatedAt=? WHERE id=?").run(body, JSON.stringify(bodyLabels(body)), time, issueId);
          changed = true;
        }
        if (changed) syncIssueTaggedUsers(db, issueId);
      }
    }).immediate();
    for (const { issueId, commentId } of updatedComments) emit({ type: "comment.updated", issueId, actorId: user.id, commentId });
    return c.json({ issues: issueIds.map((id) => issue(id, user)) });
  });
  // Every explicit project-board placement API (including the MCP adapter)
  // passes here. Reordering within a lane, removals and config relocations do
  // not enter triggers; automatic related/project moves never recurse.
  const projectBoardTransaction = <T>(c: Context<Env>, ids: string[], mutate: () => T, trackOrder = false) => ({
    immediate: () => automation.transaction(c.get("user"), ids, (ctx) => {
      const beforeBoards = new Map();
      const before = new Map(ids.map((id) => [id, issueSnapshot(db, id, beforeBoards)]));
      const result = mutate();
      const afterBoards = new Map();
      const byProject = new Map<string, BoardCard[]>();
      for (const id of ids) {
        const after = issueSnapshot(db, id, afterBoards);
        if (!after?.projectId || after.lane === null || before.get(id)?.lane === after.lane && before.get(id)?.projectId === after.projectId) continue;
        const entries = byProject.get(after.projectId) ?? [];
        entries.push({ issueId: id, lane: after.lane }); byProject.set(after.projectId, entries);
      }
      for (const [projectId, entries] of byProject) ctx.enter({ kind: "project", id: projectId, settings: board(projectId) }, entries);
      return result;
    }, trackOrder),
  });
  app.post("/api/projects/:slug/board/issues", async (c) => {
    const p = activeProject(c.req.param("slug"), c.get("user"));
    const input = z
      .object({
        issueIds: issueIdsField,
        lane: laneField,
      })
      .strict()
      .parse(await json(c));
    projectBoardTransaction(c, input.issueIds, () => {
      activeProject(p.slug, c.get("user"));
      requireVisibleLane(p.id, input.lane);
      for (const issueId of input.issueIds)
        requireBoardIssue(issueId, p.id, c.get("user"));
      for (const issueId of input.issueIds) {
        if (
          db
            .query(
              "SELECT issueId FROM board_issues WHERE projectId=? AND issueId=?",
            )
            .get(p.id, issueId)
        )
          fail(409, "Issue already on board");
        db.query("INSERT INTO board_issues (projectId,issueId,lane,position) VALUES (?,?,?,?)").run(
          p.id,
          issueId,
          input.lane,
          nextBoardPosition(p.id, input.lane),
        );
      }
    }).immediate();
    return c.json({ board: board(p.id, c.get("user")) });
  });
  app.post("/api/projects/:slug/board/issues/reorder", async (c) => {
    const input = z.object({
      issueIds: issueIdsField,
      lane: laneField,
      beforeIssueId: issueIdField.nullable(),
    }).strict().parse(await json(c));
    projectBoardTransaction(c, input.issueIds, () => {
      const p = activeProject(c.req.param("slug"), c.get("user"));
      requireVisibleLane(p.id, input.lane);
      for (const id of input.issueIds) requireBoardIssue(id, p.id, c.get("user"));
      if (input.beforeIssueId !== null) issue(input.beforeIssueId, c.get("user"));
      const current = board(p.id).cards;
      const selected = new Set(input.issueIds);
      if (input.issueIds.some((id) => !current.some((card) => card.issueId === id)))
        fail(400, "Unknown board member");
      if (input.beforeIssueId !== null && (selected.has(input.beforeIssueId) ||
        !current.some((card) => card.issueId === input.beforeIssueId && card.lane === input.lane)))
        fail(400, "Invalid destination anchor");
      const destination = current.filter((card) => card.lane === input.lane && !selected.has(card.issueId)).map((card) => card.issueId);
      const index = input.beforeIssueId === null ? destination.length : destination.indexOf(input.beforeIssueId);
      destination.splice(index, 0, ...input.issueIds);
      const previous = current.filter((card) => card.lane === input.lane).map((card) => card.issueId);
      if (previous.length !== destination.length || previous.some((id, i) => id !== destination[i])) {
        // Only the destination needs renumbering. Source gaps retain the exact
        // relative order of all remaining cards, including hidden/filter-excluded ones.
        for (const [position, issueId] of destination.entries())
          db.query("UPDATE board_issues SET lane=?,position=? WHERE projectId=? AND issueId=? AND (lane!=? OR position!=?)")
            .run(input.lane, position + 1, p.id, issueId, input.lane, position + 1);
      }
      return p.id;
    }, true).immediate();
    return c.json({ board: board(activeProject(c.req.param("slug"), c.get("user")).id, c.get("user")) });
  });
  app.put("/api/projects/:slug/board/issues", async (c) => {
    const p = activeProject(c.req.param("slug"), c.get("user"));
    const input = z.object({
      issueIds: issueIdsField,
      lane: laneField,
    }).strict().parse(await json(c));
    projectBoardTransaction(c, input.issueIds, () => {
      activeProject(p.slug, c.get("user"));
      requireVisibleLane(p.id, input.lane);
      for (const issueId of input.issueIds) requireBoardIssue(issueId, p.id, c.get("user"));
      for (const issueId of input.issueIds)
        db.query(`INSERT INTO board_issues (projectId,issueId,lane,position) VALUES (?,?,?,?)
          ON CONFLICT(projectId,issueId) DO UPDATE SET lane=excluded.lane,position=excluded.position
          WHERE board_issues.lane != excluded.lane`).run(p.id, issueId, input.lane, nextBoardPosition(p.id, input.lane));
    }).immediate();
    return c.json({ board: board(p.id, c.get("user")) });
  });
  app.patch("/api/projects/:slug/board/issues/:id", async (c) => {
    issueIdField.parse(c.req.param("id"));
    const p = activeProject(c.req.param("slug"), c.get("user"));
    const { lane } = z
      .object({ lane: laneField })
      .strict()
      .parse(await json(c));
    projectBoardTransaction(c, [c.req.param("id")], () => {
      activeProject(p.slug, c.get("user"));
      activeIssue(c.req.param("id"), c.get("user"));
      if (
        !db
          .query(
            "SELECT issueId FROM board_issues WHERE projectId=? AND issueId=?",
          )
          .get(p.id, c.req.param("id"))
      )
        fail(404, "Board member not found");
      requireVisibleLane(p.id, lane);
      db.query(
        "UPDATE board_issues SET lane=?,position=? WHERE projectId=? AND issueId=? AND lane!=?",
      ).run(lane, nextBoardPosition(p.id, lane), p.id, c.req.param("id"), lane);
    }).immediate();
    return c.json({ board: board(p.id, c.get("user")) });
  });
  app.delete("/api/projects/:slug/board/issues/:id", (c) => {
    issueIdField.parse(c.req.param("id"));
    const p = activeProject(c.req.param("slug"), c.get("user"));
    historyTransaction(c, [c.req.param("id")], () => {
      activeIssue(c.req.param("id"), c.get("user"));
      const result = db.query("DELETE FROM board_issues WHERE projectId=? AND issueId=?").run(p.id, c.req.param("id"));
      if (!result.changes) fail(404, "Board member not found");
    }).immediate();
    return c.json({ board: board(p.id, c.get("user")) });
  });
  app.get("/api/projects/:slug/issues", (c) => {
    const user = c.get("user");
    const p = projectRecord(c.req.param("slug"), user);
    const rows = db
      .query(`SELECT ${issueColumns} FROM issues i WHERE i.projectId=? AND ${visibleIssueSql} ORDER BY i.number`)
      .all(p.id, ...issueAccessParams(user));
    return c.json({ issues: serializeIssues(rows, user, p.id),
      ...(c.req.query("includeSearchComments") === "true" ? { searchComments: listSearchComments(db, user, p.id) } : {}) });
  });
  app.get("/api/issues", (c) => {
    // Return board metadata with the list so clients need no request per project.
    const user = c.get("user");
    const rows = db.query(`SELECT ${issueColumns} FROM issues i WHERE ${visibleIssueSql} ORDER BY i.createdAt,i.id`)
      .all(...issueAccessParams(user)) as { id: number; projectId: string | null }[];
    const projectIds = [...new Set(rows.flatMap((row) => row.projectId ? [row.projectId] : []))];
    return c.json({ issues: serializeIssues(rows, user), boards: Object.fromEntries(projectIds.map((id) => [id, board(id, user)])),
      ...(c.req.query("includeSearchComments") === "true" ? { searchComments: listSearchComments(db, user) } : {}) });
  });
  const createIssue = async (c: Context<Env>) => {
    const slug = c.req.param("slug");
    const fields = issueFields.extend({ lane: laneField.nullable().optional(), state: z.enum(["open", "draft"]).default("open") });
    const input = (slug ? fields : fields.extend({ projectId: text(100).nullable().optional() }))
      .parse(await json(c)) as z.infer<typeof fields> & { projectId?: string | null };
    const originalBody = input.title === undefined ? input.body : prependLegacyTitle(input.title, input.body);
    const body = appendIssueLabels(originalBody, deriveIssueTitle(originalBody), input.labels);
    if (!body.trim() || body.length > ISSUE_BODY_MAX_LENGTH)
      fail(400, "Invalid issue body");
    const result = automation.transaction(c.get("user"), [], (ctx) => {
      const time = issueEventTime(db, []);
      const projectId = slug ? activeProject(slug, c.get("user")).id : input.projectId ?? null;
      access.requireCreate(projectId, c.get("user"), "Issue");
      if (projectId !== null) requireActiveProjectId(projectId, c.get("user"));
      if (input.lane != null) {
        if (input.state === "draft") return fail(400, "Draft issues cannot be placed on a board");
        if (projectId === null) return fail(400, "Lane requires a project");
        requireVisibleLane(projectId, input.lane);
      }
      validateMentions(body, c.get("user"));
      validateAttachments(body, c.get("user"));
      const workspaceId = workspaceIdFor(c.get("user"));
      // Counter increments and issue insertion share the same immediate transaction.
      const { number } = db.query("UPDATE workspaces SET nextIssueNumber=MAX(nextIssueNumber,(SELECT COALESCE(MAX(number),0)+1 FROM issues WHERE workspaceId=?))+1 WHERE id=? RETURNING nextIssueNumber-1 AS number")
        .get(workspaceId, workspaceId) as { number: number };
      const inserted = db.query(
        "INSERT INTO issues (workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id",
      ).get(
        workspaceId,
        number,
        projectId,
        deriveIssueTitle(originalBody),
        body,
        "backlog", // Archived legacy columns; not active issue state.
        "none",
        JSON.stringify(bodyLabels(body)),
        c.get("user").id,
        time,
        time,
        input.state === "draft" ? 1 : 0,
      ) as { id: number };
      const uid = String(inserted.id);
      ctx.touch(uid, null);
      syncIssueTaggedUsers(db, uid);
      retainAttachmentReferences(db, uid, [body]);
      if (input.lane != null && projectId !== null) {
        db.query("INSERT INTO board_issues (projectId,issueId,lane,position) VALUES (?,?,?,?)")
          .run(projectId, uid, input.lane, nextBoardPosition(projectId, input.lane));
        ctx.enter({ kind: "project", id: projectId, settings: board(projectId) }, [{ issueId: uid, lane: input.lane }]);
        return { issue: issue(uid, c.get("user")), board: board(projectId, c.get("user")) };
      }
      return { issue: issue(uid, c.get("user")) };
    });
    return c.json({ ...result, issue: issue(result.issue.id, c.get("user")) });
  };
  app.post("/api/projects/:slug/issues", createIssue);
  app.post("/api/issues", createIssue);
  app.get("/api/issues/dependency-edges", (c) => {
    // Workspace/auth middleware applies above. Keep every readable edge, including
    // off-board intermediates, but expose no issue or comment content. graph()
    // runs in a single read snapshot, rechecks both endpoints' issue ACLs,
    // excludes drafts, and enforces its limits.
    const graph = dependencies.graph(c.get("user"));
    const edges = [...graph.dependencies].flatMap(([source, targets]) =>
      [...targets].map((target) => ({ source, target })),
    );
    return c.json({ edges });
  });
  app.get("/api/issues/search", (c) => {
    const query = z.string().trim().max(300).parse(c.req.query("q") ?? "");
    const limit = z.coerce.number().int().min(1).max(ISSUE_SEARCH_MAX_LIMIT).default(20).parse(c.req.query("limit"));
    return c.json(searchWorkspaceIssues(db, c.get("user"), query, limit));
  });
  app.get("/api/issues/references", (c) => {
    const query = z.string().trim().max(300).parse(c.req.query("q") ?? "");
    const numeric = query.replace(/^!/, "");
    const exactId = issueIdField.safeParse(numeric);
    const rows = exactId.success
      ? db.query(`SELECT i.id,i.number,i.title,i.closedAt,i.isDraft FROM issues i WHERE i.number=? AND ${visibleIssueSql} LIMIT 20`)
        .all(exactId.data, ...issueAccessParams(c.get("user")))
      : db.query(`SELECT i.id,i.number,i.title,i.closedAt,i.isDraft FROM issues i WHERE instr(lower(i.title),lower(?))>0 AND ${visibleIssueSql} ORDER BY i.number DESC LIMIT 20`)
        .all(query, ...issueAccessParams(c.get("user")));
    return c.json({ issues: (rows as { id: number; number: number; title: string; closedAt: string | null; isDraft: number }[]).map((row) => ({
      id: String(row.id), number: row.number, title: row.title, state: row.isDraft ? "draft" as const : row.closedAt ? "closed" as const : "open" as const,
    })) });
  });
  // Pages refresh the plugin links of every issue they show (cards, rows, the
  // open issue) every 10 seconds, in one request instead of one per issue. Each
  // issue gets exactly the detail route's checks; issues that do not exist or
  // that the caller cannot read are listed in `missing` instead of failing the
  // others.
  const externalLinkIds = z.string().max(EXTERNAL_LINKS_BATCH_LIMIT * 17)
    .transform((value) => [...new Set(value.split(","))])
    .pipe(z.array(issueIdField).min(1).max(EXTERNAL_LINKS_BATCH_LIMIT));
  app.get("/api/issues/external-links", (c) => {
    const ids = externalLinkIds.safeParse(c.req.query("ids") ?? "");
    if (!ids.success) return fail(400, `Pass 1 to ${EXTERNAL_LINKS_BATCH_LIMIT} comma-separated issue IDs as ids`);
    const user = c.get("user");
    const visible = new Set(
      (db.query(`SELECT CAST(i.id AS TEXT) AS id FROM issues i WHERE i.id IN (${ids.data.map(() => "?").join(",")}) AND ${visibleIssueSql}`)
        .all(...ids.data, ...issueAccessParams(user)) as { id: string }[]).map((row) => row.id),
    );
    const readableIds = ids.data.filter((id) => visible.has(id));
    const missing = ids.data.filter((id) => !visible.has(id));
    const batch = plugins.linksBatch(readableIds, workspaceIdFor(user), user);
    const links: ExternalLinksBatch["links"] = {};
    for (const id of readableIds) links[id] = batch.get(id) ?? [];
    // Cards and rows refresh the badges tools attach along with the plugin links.
    const badgeBatch = annotations.badgesBatch(readableIds, workspaceIdFor(user));
    const badges: Record<string, IssueBadge[]> = {};
    for (const id of readableIds) badges[id] = badgeBatch.get(id) ?? [];
    return c.json({ links, missing, badges });
  });
  app.get("/api/issues/:id/backlinks", (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    const user = c.get("user");
    const target = issue(canonical.data, user);
    return c.json(backlinks.incoming(target, user));
  });
  app.get("/api/issues/:id/dependencies", (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    const user = c.get("user");
    issue(canonical.data, user);
    return c.json(dependencies.describe(dependencies.graph(user), canonical.data));
  });
  app.get("/api/issues/:id/history", (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    const current = issue(canonical.data, c.get("user"));
    const before = c.req.query("before");
    const limit = c.req.query("limit");
    const cursor = before === undefined ? null : Number(issueIdField.parse(before));
    const size = limit === undefined ? 50 : Number(issueIdField.parse(limit));
    if (size > 100) fail(400, "Limit must be between 1 and 100");
    return c.json(readHistory(db, current.id, cursor, size, c.get("user")));
  });
  app.get("/api/issues/by-number/:number", (c) => {
    const number = issueIdField.safeParse(c.req.param("number"));
    if (!number.success) return fail(404, "Issue not found");
    const row = db.query("SELECT id FROM issues WHERE workspaceId=? AND number=?").get(workspaceIdFor(c.get("user")), number.data) as { id: number } | null;
    if (!row) return fail(404, "Issue not found");
    const current = issue(row.id, c.get("user"));
    return c.json({ issue: current, comments: db.query("SELECT *,CAST(issueId AS TEXT) AS issueId FROM comments WHERE issueId=? ORDER BY createdAt,id").all(current.id) as Comment[] });
  });
  app.get("/api/issues/:id", (c) => {
    const canonical = issueIdField.safeParse(c.req.param("id"));
    if (!canonical.success) return fail(404, "Issue not found");
    const current = issue(canonical.data, c.get("user"));
    return c.json({
      issue: current,
      comments: db.query("SELECT *,CAST(issueId AS TEXT) AS issueId FROM comments WHERE issueId=? ORDER BY createdAt,id").all(current.id) as Comment[],
    });
  });
  app.get("/api/issues/:id/deadline", (c) => {
    const current = issue(issueIdField.parse(c.req.param("id")), c.get("user"));
    return c.json(deadlines.graph(c.get("user")).constraints(current.id));
  });
  app.patch("/api/issues/:id/deadline", async (c) => {
    const input = z.object({ deadlineAt: z.iso.datetime({ offset: true }).nullable(), expectedUpdatedAt: z.iso.datetime() }).strict().parse(await json(c));
    const issueId = issueIdField.parse(c.req.param("id")), user = c.get("user");
    deadlines.transaction(user, () => {
      const current = activeIssue(issueId, user);
      if (current.updatedAt !== input.expectedUpdatedAt) fail(409, "Issue changed since it was read; read it again before updating");
      const at = input.deadlineAt === null ? null : new Date(input.deadlineAt).toISOString();
      const constraints = deadlines.graph(user).constraints(issueId);
      if (at && (constraints.min && at < constraints.min.at || constraints.max && at > constraints.max.at))
        throw new DeadlineConflict(constraints);
      db.query("UPDATE issues SET deadlineAt=? WHERE id=?").run(at, issueId);
    });
    return c.json(issue(issueId, user));
  });
  app.post("/api/issues/:id/close", async (c) => {
    const issueId = issueIdField.parse(c.req.param("id"));
    const input = closeFields.parse(await json(c));
    const user = c.get("user");
    let comment: Comment | undefined;
    historyTransaction(c, [issueId], (time) => {
      const current = activeIssue(issueId, user);
      if (current.state !== "open") fail(409, current.state === "draft" ? "Publish draft issue before closing it" : "Issue is already closed");
      if (input.reason === "duplicate") {
        if (!input.duplicateOfId || input.duplicateOfId === issueId) return fail(400, "A distinct duplicate target is required");
        if (!visibleDuplicate(input.duplicateOfId, user)) fail(404, "Duplicate target not found");
      } else if (input.duplicateOfId !== undefined) fail(400, "Duplicate target requires duplicate reason");
      db.query("UPDATE issues SET closedAt=?,closedById=?,closeReason=?,duplicateOfId=?,updatedAt=? WHERE id=?")
        .run(time, user.id, input.reason, input.duplicateOfId ?? null, time, issueId);
      if (input.comment !== undefined) {
        validateMentions(input.comment, user);
        validateAttachments(input.comment, user);
        comment = { id: id(), issueId, authorId: user.id, body: input.comment, createdAt: time, updatedAt: time };
        db.query("INSERT INTO comments VALUES (?,?,?,?,?,?)")
          .run(comment.id, issueId, user.id, comment.body, time, time);
        syncIssueTaggedUsers(db, issueId);
        retainAttachmentReferences(db, issueId, [comment.body]);
        recordHistory(db, issueId, user.id, "commented", [{ field: "comment", before: null, after: comment.body }], time);
      }
    }).immediate();
    if (comment) emit({ type: "comment.created", issueId, actorId: user.id, commentId: comment.id });
    return c.json({ issue: issue(issueId, user), ...(comment ? { comment } : {}) });
  });
  // A vote changes only the rank counter. Anyone who may edit a published issue
  // in an active project can vote, as often as they like; delta batches several
  // up- or downvotes. Votes are not edits: no history, updatedAt, notification
  // or plugin event, so they never invalidate an expectedUpdatedAt guard.
  const voteFields = z.object({
    delta: z.number().int().min(-MAX_VOTE_DELTA).max(MAX_VOTE_DELTA).refine((delta) => delta !== 0),
  }).strict();
  app.post("/api/issues/:id/vote", async (c) => {
    const issueId = issueIdField.safeParse(c.req.param("id"));
    if (!issueId.success) return fail(404, "Issue not found");
    const user = c.get("user");
    const { delta } = voteFields.parse(await json(c));
    db.transaction(() => {
      const current = activeIssue(issueId.data, user);
      if (current.state === "draft") fail(409, "Publish draft issue before voting on it");
      db.query("UPDATE issues SET rank=rank+? WHERE id=?").run(delta, current.id);
    }).immediate();
    return c.json({ issue: issue(issueId.data, user) });
  });
  const updateIssue = (c: Context<Env>, raw: unknown, publish = false) => {
    const issueId = issueIdField.parse(c.req.param("id"));
    const current = activeIssue(issueId, c.get("user"));
    const parsed = issueUpdateFields.parse(raw);
    const input = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => Object.hasOwn(raw as object, key)),
    ) as z.infer<typeof issueUpdateFields>;
    if (!Object.keys(input).some((key) => key !== "expectedUpdatedAt")) return fail(400, "No changes");
    const originalBody =
      input.title === undefined
        ? (input.body ?? current.body)
        : input.body === undefined
          ? replaceLeadingTitle(input.title, current.body)
          : prependLegacyTitle(input.title, input.body);
    const body = appendIssueLabels(originalBody, current.title, input.labels ?? []);
    if (input.body !== undefined || input.title !== undefined || input.labels !== undefined) {
      if (!body.trim() || body.length > ISSUE_BODY_MAX_LENGTH)
        fail(400, "Invalid issue body");
    }
    const merged = {
      ...current,
      ...input,
      body,
      labels: body !== current.body ? bodyLabels(body) : current.labels,
      title:
        input.body !== undefined || input.title !== undefined
          ? deriveIssueTitle(originalBody)
          : current.title,
    };
    historyTransaction(c, [current.id], (time) => {
      const latest = activeIssue(current.id, c.get("user"));
      // Compare inside the write transaction, not in the MCP facade: all callers
      // share the same atomic guard and stale writes cannot overwrite newer work.
      if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== latest.updatedAt)
        fail(409, "Issue changed since it was read; read it again before updating");
      if (publish && latest.state !== "draft") fail(409, "Only drafts can be published");
      if (input.state === "draft" && latest.state !== "draft") fail(409, "Published issues cannot become drafts");
      if (input.state === "closed" && latest.state === "draft") fail(409, "Publish draft issue before closing it");
      if (input.projectId !== undefined && input.projectId !== latest.projectId) {
        if (latest.authorId === c.get("user").id) access.requireCreate(input.projectId, c.get("user"));
        else access.requireWrite(input.projectId, c.get("user"));
      }
      if (input.projectId != null) requireActiveProjectId(input.projectId, c.get("user"));
      if (body !== current.body) validateAttachments(body, c.get("user"));
      if (input.projectId !== undefined && input.projectId !== current.projectId) {
        db.query("DELETE FROM board_issues WHERE issueId=?").run(current.id);
        db.query("UPDATE issues SET projectId=? WHERE id=?").run(input.projectId, current.id);
      }
      if (input.body !== undefined) validateMentions(body, c.get("user"));
      else if (input.title !== undefined) validateMentions(input.title, c.get("user"));
      db.query(
        "UPDATE issues SET title=?,body=?,labels=? WHERE id=?",
      ).run(
        merged.title,
        merged.body,
        JSON.stringify(merged.labels),
        current.id,
      );
      // Closing an already closed issue keeps its original close time and closer.
      if (input.state === "closed")
        db.query(
          "UPDATE issues SET closedAt=?,closedById=?,closeReason='completed',duplicateOfId=NULL WHERE id=? AND closedAt IS NULL",
        ).run(time, c.get("user").id, current.id);
      else if (input.state === "open")
        db.query(
          "UPDATE issues SET isDraft=0,closedAt=NULL,closedById=NULL,closeReason=NULL,duplicateOfId=NULL WHERE id=?",
        ).run(current.id);
      if (body !== current.body)
        syncIssueTaggedUsers(db, current.id);
      retainAttachmentReferences(db, current.id, [current.body, body]);
    }).immediate();
    return c.json({ issue: issue(current.id, c.get("user")) });
  };
  app.patch("/api/issues/:id", async (c) => updateIssue(c, await json(c)));
  app.post("/api/issues/:id/publish", async (c) => {
    const input = z.object({ expectedUpdatedAt: z.iso.datetime() }).strict().parse(await json(c));
    return updateIssue(c, { ...input, state: "open" }, true);
  });
  // Deletion cannot be undone, so published issues need a workspace owner or
  // administrator. A personal draft is visible only to its author, who may
  // delete it whatever their project permissions. Archived projects keep their
  // published issues read-only, but nobody else can see a draft, and an author
  // without Full access could never restore the project, so drafts go anyway.
  const deletableIssue = (issueId: string, user: User) => {
    const current = issue(issueId, user);
    const draft = current.state === "draft";
    if (!draft && !access.canManageWorkspace(user))
      fail(403, "Only workspace owners and administrators can delete published issues");
    access.requireIssueWrite(current, user);
    if (!draft && current.projectId !== null) requireActiveProjectId(current.projectId, user);
    return current;
  };
  // All issues or none. The deadline transaction records the schedule changes
  // the deletion causes for the issues that remain.
  const deleteIssues = async (issueIds: string[], user: User, expectedUpdatedAt?: string) => {
    let files: string[] = [];
    const deleted = deadlines.transaction(user, () => {
      const targets = issueIds.map((issueId) => deletableIssue(issueId, user));
      if (expectedUpdatedAt !== undefined && targets.some((target) => target.updatedAt !== expectedUpdatedAt))
        fail(409, "Issue changed since it was read; read it again before deleting");
      files = purgeIssues(db, workspaceIdFor(user), targets.map((target) => target.id)).attachmentIds;
      return targets.map(({ id, number, title }) => ({ id, number, title }));
    });
    // Only committed deletions remove files; a rejected request keeps them all.
    await Promise.all(files.map((attachmentId) => unlink(resolve(uploads, attachmentId)).catch(() => {})));
    return deleted;
  };
  app.delete("/api/issues/:id", async (c) => {
    const issueId = issueIdField.safeParse(c.req.param("id"));
    if (!issueId.success) return fail(404, "Issue not found");
    const expectedUpdatedAt = z.iso.datetime().optional().parse(c.req.query("expectedUpdatedAt"));
    return c.json({ ok: true, deleted: await deleteIssues([issueId.data], c.get("user"), expectedUpdatedAt) });
  });
  app.post("/api/issues/delete", async (c) => {
    const input = z.object({ issueIds: issueIdsField }).strict().parse(await json(c));
    return c.json({ ok: true, deleted: await deleteIssues(input.issueIds, c.get("user")) });
  });
  app.post("/api/issues/:id/comments", async (c) => {
    const i = activeIssue(issueIdField.parse(c.req.param("id")), c.get("user"));
    const { body } = z
      .object({ body: text(100000) })
      .strict()
      .parse(await json(c));
    const uid = id();
    deadlines.transaction(c.get("user"), () => {
      activeIssue(i.id, c.get("user"));
      const time = issueEventTime(db, [i.id]);
      validateMentions(body, c.get("user"));
      validateAttachments(body, c.get("user"));
      db.query("INSERT INTO comments VALUES (?,?,?,?,?,?)").run(
        uid, i.id, c.get("user").id, body, time, time,
      );
      syncIssueTaggedUsers(db, i.id);
      retainAttachmentReferences(db, i.id, [body]);
      recordHistory(db, i.id, c.get("user").id, "commented", [{ field: "comment", before: null, after: body }], time);
    });
    emit({ type: "comment.created", issueId: i.id, actorId: c.get("user").id, commentId: uid });
    return c.json({
      comment: db
        .query("SELECT * FROM comments WHERE id=?")
        .get(uid) as Comment,
      issue: issue(i.id, c.get("user")),
    });
  });
  const ownedComment = (c: any) => {
    const row = db
      .query("SELECT * FROM comments WHERE id=?")
      .get(c.req.param("id")) as Comment | null;
    if (!row) return fail(404, "Comment not found");
    issue(row.issueId, c.get("user"));
    if (row.authorId !== c.get("user").id && !access.canManageWorkspace(c.get("user")))
      fail(403, "Not permitted");
    return row;
  };
  app.patch("/api/comments/:id", async (c) => {
    const row = ownedComment(c);
    activeIssue(row.issueId, c.get("user"));
    const { body, expectedUpdatedAt } = z
      .object({ body: text(100000), expectedUpdatedAt: z.iso.datetime().optional() })
      .strict()
      .parse(await json(c));
    const changed = deadlines.transaction(c.get("user"), () => {
      activeIssue(row.issueId, c.get("user"));
      const previous = ownedComment(c);
      if (expectedUpdatedAt !== undefined && previous.updatedAt !== expectedUpdatedAt)
        fail(409, "Comment changed since it was read; read it again before updating");
      if (previous.body === body) return false;
      const time = issueEventTime(db, [row.issueId]);
      validateMentions(body, c.get("user"));
      validateAttachments(body, c.get("user"));
      retainAttachmentReferences(db, row.issueId, [previous.body, body]);
      db.query("UPDATE comments SET body=?,updatedAt=? WHERE id=?").run(body, time, row.id);
      recordHistory(db, row.issueId, c.get("user").id, "comment_edited", [{ field: "comment", before: previous.body, after: body }], time);
      syncIssueTaggedUsers(db, row.issueId);
      return true;
    });
    if (changed) emit({ type: "comment.updated", issueId: row.issueId, actorId: c.get("user").id, commentId: row.id });
    return c.json({
      comment: db
        .query("SELECT * FROM comments WHERE id=?")
        .get(row.id) as Comment,
      issue: issue(row.issueId, c.get("user")),
    });
  });
  app.delete("/api/comments/:id", (c) => {
    const expectedUpdatedAt = z.iso.datetime().optional().parse(c.req.query("expectedUpdatedAt"));
    const row = ownedComment(c);
    activeIssue(row.issueId, c.get("user"));
    deadlines.transaction(c.get("user"), () => {
      activeIssue(row.issueId, c.get("user"));
      const previous = ownedComment(c);
      if (expectedUpdatedAt !== undefined && previous.updatedAt !== expectedUpdatedAt)
        fail(409, "Comment changed since it was read; read it again before deleting");
      retainAttachmentReferences(db, row.issueId, [previous.body]);
      db.query("DELETE FROM comments WHERE id=?").run(row.id);
      recordHistory(db, row.issueId, c.get("user").id, "comment_deleted", [{ field: "comment", before: previous.body, after: null }]);
      syncIssueTaggedUsers(db, row.issueId);
    });
    return c.json({ ok: true, issue: issue(row.issueId, c.get("user")) });
  });
  app.post("/api/uploads", async (c) => {
    if (!access.canWriteAny(c.get("user"))) fail(403, "Issue creation or edit permission required");
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return fail(400, "Invalid multipart form");
    }
    const file = form.get("file");
    if (!(file instanceof File)) return fail(400, "File required");
    if (file.size > 10 * 1024 * 1024) return fail(413, "File too large");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffRaster(bytes);
    const uid = id();
    const name =
      file.name.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 200) || "file";
    const path = resolve(uploads, uid);
    try {
      await Bun.write(path, bytes);
      db.query("INSERT INTO attachments (id,name,mime,size,uploaderId,workspaceId) VALUES (?,?,?,?,?,?)").run(
        uid,
        name,
        mime,
        file.size,
        c.get("user").id,
        workspaceIdFor(c.get("user")),
      );
    } catch (e) {
      await unlink(path).catch(() => {});
      throw e;
    }
    return c.json({
      attachment: {
        id: uid,
        name,
        url: `/api/uploads/${uid}/${encodeURIComponent(name)}${c.get("user").workspaceSlug !== "default" ? `?workspace=${c.get("user").workspaceSlug}` : ""}`,
        mime,
        size: file.size,
      },
    });
  });
  app.get("/api/uploads/:id/:name", async (c) => {
    const row = db
      .query("SELECT * FROM attachments WHERE id=?")
      .get(c.req.param("id")) as {
      id: string;
      name: string;
      mime: string;
      size: number;
    } | null;
    if (!row || row.name !== c.req.param("name") || !canReadAttachment(db, row.id, c.get("user")))
      return fail(404, "Attachment not found");
    const file = Bun.file(resolve(uploads, row.id));
    if (!(await file.exists())) return fail(404, "Attachment not found");
    c.header("Content-Type", row.mime);
    c.header(
      "Content-Disposition",
      `${row.mime.startsWith("image/") ? "inline" : "attachment"}; filename="download"; filename*=UTF-8''${encodeURIComponent(row.name).replace(/'/g, "%27")}`,
    );
    c.header("Content-Security-Policy", "default-src 'none'; sandbox");
    return c.body(await file.arrayBuffer());
  });
  app.notFound((c) => c.json({ error: "Not found" }, 404));
  return Object.assign(app, { db, plugins, close: () => { notifications.close(); void plugins.close(); db.close(); }, baseUrl });
}

export function sniffRaster(b: Uint8Array): string {
  if (
    b.length >= 24 &&
    Buffer.from(b.subarray(0, 8)).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    ) &&
    Buffer.from(b.subarray(12, 16)).toString() === "IHDR"
  )
    return "image/png";
  if (b.length >= 4 && b[0] === 255 && b[1] === 216 && b[2] === 255)
    return "image/jpeg";
  if (
    b.length >= 10 &&
    ["GIF87a", "GIF89a"].includes(Buffer.from(b.subarray(0, 6)).toString())
  )
    return "image/gif";
  if (
    b.length >= 16 &&
    Buffer.from(b.subarray(0, 4)).toString() === "RIFF" &&
    Buffer.from(b.subarray(8, 12)).toString() === "WEBP"
  )
    return "image/webp";
  return "application/octet-stream";
}
