import { Database } from "bun:sqlite";
import { normalizeBoardLaneNames } from "../shared/lane-names";
import type { BoardLane } from "../shared/types";
import { appendIssueLabels, extractIssueLabels } from "../shared/labels";
import { isLabel } from "../shared/hashtag-matches";
import { extractMentionUserIds } from "../shared/mentions";
import { deriveIssueTitle, prependLegacyTitle } from "../shared/issue-content";
import { retainAttachmentReferences } from "./attachments";
import { extractDependencyNumbers } from "../shared/issue-dependencies";
import { createContentRevision, ensureContentRevisionTriggers } from "./content-revision";

/** Called inside the content write transaction; historical unknown IDs are ignored. */
export function syncIssueTaggedUsers(db: Database, issueId: string) {
  const bodies = db.query("SELECT body FROM issues WHERE id=? UNION ALL SELECT body FROM comments WHERE issueId=?").all(issueId, issueId) as { body: string }[];
  const ids = new Set(bodies.flatMap(({ body }) => extractMentionUserIds(body)));
  db.query("DELETE FROM issue_tagged_users WHERE issueId=?").run(issueId);
  for (const userId of ids)
    db.query("INSERT INTO issue_tagged_users (issueId,userId) SELECT ?,id FROM users WHERE id=?").run(issueId, userId);
}

export interface MigrationWorkspaceOptions {
  workspaceName?: string;
  workspaceSlug?: string;
}

/** Validate before opening SQLite (or creating any application data files). */
export function migrationWorkspaceOptions(options: MigrationWorkspaceOptions = {}) {
  const workspaceName = options.workspaceName === undefined ? "Default" : options.workspaceName.trim();
  const workspaceSlug = options.workspaceSlug ?? "default";
  if (!workspaceName || workspaceName.length > 100)
    throw new Error("MIGRATION_WORKSPACE_NAME must contain 1 to 100 characters after trimming");
  if (workspaceSlug.length > 70 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(workspaceSlug))
    throw new Error("MIGRATION_WORKSPACE_SLUG must be 1 to 70 lowercase letters/digits with single hyphen separators");
  return { workspaceName, workspaceSlug };
}

/** Where migration 36 moves each instance-wide plugin configuration: to every
 * workspace whose projects it maps, or Default when it maps none. r5d acted in
 * every workspace (launches, feed badges), so it also goes to Default and to
 * each workspace whose issues have manual r5d links. Each copy keeps the saved
 * credentials and only its own workspace's project mappings. */
function migratePluginsToWorkspaces(db: Database) {
  const workspaceIds = (db.query("SELECT id FROM workspaces ORDER BY createdAt,id").all() as { id: string }[]).map((row) => row.id);
  const fallback = workspaceIds.includes("default") ? "default" : workspaceIds[0];
  const projectWorkspace = (projectId: unknown) => typeof projectId === "string"
    ? (db.query("SELECT workspaceId FROM projects WHERE id=?").get(projectId) as { workspaceId: string } | null)?.workspaceId ?? null : null;
  const issueWorkspace = (issueId: string) =>
    (db.query("SELECT workspaceId FROM issues WHERE id=?").get(issueId) as { workspaceId: string } | null)?.workspaceId ?? null;
  const settings = db.query("SELECT pluginId,enabled,value,secrets FROM plugin_settings ORDER BY pluginId").all() as { pluginId: string; enabled: number; value: string; secrets: string }[];
  const state = db.query("SELECT pluginId,key,value FROM plugin_state ORDER BY pluginId,key").all() as { pluginId: string; key: string; value: string }[];
  /** The workspace of the issue or project a state entry is about; undefined for plugin-wide entries. */
  function subject(pluginId: string, key: string): string | null | undefined {
    const issue = (pluginId === "r5d" ? /^manual:(\d+)$/ : pluginId === "github" ? /^pullUpdated:(\d+):/ : null)?.exec(key);
    if (issue) return issueWorkspace(issue[1]!);
    const project = pluginId === "github" ? /^merge:([^:]+):/.exec(key) : null;
    return project ? projectWorkspace(project[1]) : undefined;
  }
  const copies = new Map<string, Set<string>>();
  for (const row of settings) {
    const value = JSON.parse(row.value) as Record<string, unknown>;
    const mappings = Array.isArray(value.projects) ? value.projects as { projectId?: unknown }[] : [];
    const targets = new Set<string>(row.pluginId === "r5d" && fallback ? [fallback] : []);
    for (const mapping of mappings) {
      const workspaceId = projectWorkspace(mapping?.projectId);
      if (workspaceId) targets.add(workspaceId);
    }
    if (row.pluginId === "r5d")
      for (const entry of state) {
        if (entry.pluginId !== "r5d" || !entry.key.startsWith("manual:")) continue;
        const bindings = JSON.parse(entry.value) as unknown;
        const workspaceId = Array.isArray(bindings) && bindings.length ? subject("r5d", entry.key) : null;
        if (workspaceId) targets.add(workspaceId);
      }
    if (!targets.size && fallback) targets.add(fallback);
    copies.set(row.pluginId, targets);
    for (const workspaceId of targets) {
      const own = Array.isArray(value.projects)
        ? { ...value, projects: mappings.filter((mapping) => projectWorkspace(mapping?.projectId) === workspaceId) }
        : value;
      db.query("INSERT INTO workspace_plugin_settings VALUES (?,?,?,?,?)").run(workspaceId, row.pluginId, row.enabled ? 1 : 0, JSON.stringify(own), row.secrets);
    }
  }
  const put = db.query("INSERT INTO workspace_plugin_state VALUES (?,?,?,?)");
  for (const entry of state) {
    const owner = subject(entry.pluginId, entry.key);
    // State about an issue or project follows its workspace, configured there or not.
    if (owner !== undefined) {
      const workspaceId = owner ?? fallback;
      if (workspaceId) put.run(workspaceId, entry.pluginId, entry.key, entry.value);
      continue;
    }
    const targets = copies.get(entry.pluginId) ?? new Set(fallback ? [fallback] : []);
    for (const workspaceId of targets) {
      if (entry.pluginId === "github" && entry.key === "mappingStarts") {
        // Activation times of this workspace's mappings only (`projectId:repository`).
        const starts = Object.entries((JSON.parse(entry.value) ?? {}) as Record<string, unknown>)
          .filter(([mapping]) => projectWorkspace(mapping.split(":")[0]) === workspaceId);
        if (starts.length) put.run(workspaceId, entry.pluginId, entry.key, JSON.stringify(Object.fromEntries(starts)));
      } else put.run(workspaceId, entry.pluginId, entry.key, entry.value);
    }
  }
}

export function openDatabase(path: string, targetVersion: 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 | 40 | 41 | 42 = 42, options: MigrationWorkspaceOptions = {}) {
  const migrationWorkspace = migrationWorkspaceOptions(options);
  const db = new Database(path, { create: true, strict: true });
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY)",
  );
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=1").get())
      return;
    db.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE, role TEXT NOT NULL, createdAt TEXT NOT NULL, password TEXT);
      CREATE TABLE identities (issuer TEXT NOT NULL, subject TEXT NOT NULL, userId TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(issuer,subject));
      CREATE TABLE sessions (hash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
      CREATE TABLE oidc_flows (hash TEXT PRIMARY KEY, state TEXT NOT NULL, verifier TEXT NOT NULL, nonce TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL, createdAt TEXT NOT NULL);
      CREATE TABLE issues (id TEXT PRIMARY KEY, number INTEGER NOT NULL, projectId TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, priority TEXT NOT NULL, labels TEXT NOT NULL, assigneeId TEXT REFERENCES users(id), authorId TEXT NOT NULL REFERENCES users(id), createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(projectId,number));
      CREATE TABLE comments (id TEXT PRIMARY KEY, issueId TEXT NOT NULL REFERENCES issues(id), authorId TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
      CREATE TABLE attachments (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL);
      CREATE INDEX issues_project ON issues(projectId);
      CREATE INDEX comments_issue ON comments(issueId);
      CREATE INDEX sessions_expiry ON sessions(expires);
      INSERT INTO migrations VALUES (1);
    `);
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=2").get())
      return;
    db.exec(`
      CREATE TABLE project_boards (
        projectId TEXT PRIMARY KEY REFERENCES projects(id),
        lanes TEXT NOT NULL,
        issueIds TEXT NOT NULL
      );
      INSERT INTO migrations VALUES (2);
    `);
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=3").get())
      return;
    const rows = db.query("SELECT id,title,body FROM issues").all() as {
      id: string;
      title: string;
      body: string;
    }[];
    for (const row of rows) {
      const body = prependLegacyTitle(row.title, row.body);
      db.query("UPDATE issues SET title=?,body=? WHERE id=?").run(
        deriveIssueTitle(body),
        body,
        row.id,
      );
    }
    db.query("INSERT INTO migrations VALUES (3)").run();
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=4").get())
      return;
    // Keep legacy selections and issue status/priority as archive, never active state.
    db.exec(`
      ALTER TABLE project_boards RENAME TO legacy_project_boards;
      CREATE TABLE project_boards (
        projectId TEXT PRIMARY KEY REFERENCES projects(id), lanes TEXT NOT NULL
      );
      CREATE UNIQUE INDEX issues_project_id ON issues(projectId,id);
      CREATE TABLE board_issues (
        projectId TEXT NOT NULL REFERENCES projects(id),
        issueId TEXT NOT NULL,
        lane TEXT NOT NULL CHECK(lane IN ('todo','in_progress','done')),
        PRIMARY KEY(projectId,issueId),
        FOREIGN KEY(projectId,issueId) REFERENCES issues(projectId,id) ON DELETE CASCADE
      );
    `);
    const lanes = ["todo", "in_progress", "done"];
    const projects = db.query("SELECT id FROM projects").all() as {
      id: string;
    }[];
    for (const project of projects) {
      const old = db
        .query(
          "SELECT lanes,issueIds FROM legacy_project_boards WHERE projectId=?",
        )
        .get(project.id) as { lanes: string; issueIds: string } | null;
      const visible = old
        ? (JSON.parse(old.lanes) as string[]).map((l) =>
            l === "backlog" ? "todo" : l,
          )
        : lanes;
      const normalized = lanes.filter((l) => visible.includes(l));
      db.query("INSERT INTO project_boards VALUES (?,?)").run(
        project.id,
        JSON.stringify(normalized.length ? normalized : lanes),
      );
      const selected = old
        ? (JSON.parse(old.issueIds) as string[] | null)
        : null;
      const issues = db
        .query("SELECT CAST(id AS TEXT) AS id,status FROM issues WHERE projectId=? ORDER BY number")
        .all(project.id) as { id: string; status: string }[];
      for (const issue of issues) {
        if (
          selected !== null
            ? !selected.includes(issue.id)
            : !lanes.includes(issue.status)
        )
          continue;
        const lane = lanes.includes(issue.status) ? issue.status : "todo";
        db.query("INSERT INTO board_issues VALUES (?,?,?)").run(
          project.id,
          issue.id,
          lane,
        );
      }
    }
    db.query("INSERT INTO migrations VALUES (4)").run();
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=5").get())
      return;
    // Add definitions without changing visibility or existing placements. Rebuild
    // only the membership table to remove the old default-only lane CHECK.
    db.exec(`
      ALTER TABLE project_boards ADD COLUMN customLanes TEXT NOT NULL DEFAULT '[]';
      CREATE TABLE board_issues_custom (
        projectId TEXT NOT NULL REFERENCES projects(id),
        issueId TEXT NOT NULL,
        lane TEXT NOT NULL,
        PRIMARY KEY(projectId,issueId),
        FOREIGN KEY(projectId,issueId) REFERENCES issues(projectId,id) ON DELETE CASCADE
      );
      INSERT INTO board_issues_custom SELECT projectId,issueId,lane FROM board_issues;
      DROP TABLE board_issues;
      ALTER TABLE board_issues_custom RENAME TO board_issues;
      INSERT INTO migrations VALUES (5);
    `);
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=6").get())
      return;
    // Additive lifecycle columns: NULL keeps every existing issue open and every
    // project active. Each column is added only when missing, so replaying this
    // version over a schema that already has them is safe.
    const additions = [
      ["issues", "closedAt", "TEXT"],
      ["issues", "closedById", "TEXT REFERENCES users(id)"],
      ["projects", "archivedAt", "TEXT"],
      ["projects", "archivedById", "TEXT REFERENCES users(id)"],
    ] as const;
    for (const [table, column, definition] of additions) {
      const columns = db.query(`PRAGMA table_info(${table})`).all() as {
        name: string;
      }[];
      if (!columns.some((c) => c.name === column))
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
    db.query("INSERT INTO migrations VALUES (6)").run();
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=7").get()) return;
    db.exec(`CREATE TABLE IF NOT EXISTS issue_tagged_users (
      issueId TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id),
      PRIMARY KEY(issueId,userId)
    );`);
    for (const { id } of db.query("SELECT id FROM issues").all() as { id: string }[])
      syncIssueTaggedUsers(db, id);
    db.query("INSERT INTO migrations VALUES (7)").run();
  }).immediate();
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=8").get()) return;
    const rows = db.query("SELECT id,title,body,labels FROM issues").all() as { id: string; title: string; body: string; labels: string }[];
    for (const row of rows) {
      // Migration does not truncate historical text or enforce new-write limits.
      const body = appendIssueLabels(row.body, row.title, (JSON.parse(row.labels) as string[]).filter(isLabel));
      db.query("UPDATE issues SET body=?,labels=? WHERE id=?").run(body, JSON.stringify(extractIssueLabels(body)), row.id);
      syncIssueTaggedUsers(db, row.id);
    }
    db.query("INSERT INTO migrations VALUES (8)").run();
  }).immediate();
  // SQLite cannot drop NOT NULL in place. Disable FK actions *outside* the
  // transaction so replacing the parent cannot cascade-delete child rows.
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=9").get()) return;
      const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name='issues'").get() as { sql: string };
      const objects = db.query("SELECT sql FROM sqlite_schema WHERE tbl_name='issues' AND type IN ('index','trigger') AND sql IS NOT NULL").all() as { sql: string }[];
      // Preserve the original table definition (including legacy columns and
      // constraints) and every explicit index/trigger instead of enumerating them.
      const definition = sql.replace(/^CREATE TABLE\s+(?:"issues"|issues)/i, 'CREATE TABLE issues_nullable')
        .replace(/\bprojectId\s+TEXT\s+NOT NULL\b/i, 'projectId TEXT');
      if (definition === sql) throw new Error("Unexpected issues table definition");
      db.exec(definition);
      const columns = db.query("PRAGMA table_xinfo(issues)").all() as { name: string; hidden: number }[];
      const names = columns.filter((c) => !c.hidden).map((c) => `"${c.name.replaceAll('"', '""')}"`).join(',');
      db.exec(`INSERT INTO issues_nullable (${names}) SELECT ${names} FROM issues;
        DROP TABLE issues;
        ALTER TABLE issues_nullable RENAME TO issues;`);
      for (const object of objects) db.exec(object.sql);
      // SQLite's ordinary composite UNIQUE permits repeated NULL values.
      db.exec("CREATE UNIQUE INDEX IF NOT EXISTS issues_unlinked_number ON issues(number) WHERE projectId IS NULL");
      if (db.query("PRAGMA foreign_key_check").all().length)
        throw new Error("Foreign key violation during issues migration");
      db.query("INSERT INTO migrations VALUES (9)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=10").get()) return;
    db.exec("ALTER TABLE board_issues ADD COLUMN position INTEGER NOT NULL DEFAULT 0");
    // Issue numbers are unique within a project, so using them as initial
    // positions preserves each old lane's ascending-number subsequence.
    db.exec(`UPDATE board_issues SET position=(SELECT number FROM issues WHERE id=board_issues.issueId);
      CREATE INDEX board_issues_order ON board_issues(projectId,lane,position);
      INSERT INTO migrations VALUES (10);`);
  }).immediate();
  if (targetVersion < 11) return db; // Historical fixtures may stop before the ID migration.
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=11").get()) return;
      const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name='issues'").get() as { sql: string };
      const objects = db.query("SELECT sql FROM sqlite_schema WHERE tbl_name='issues' AND type IN ('index','trigger') AND sql IS NOT NULL").all() as { sql: string }[];
      const definition = sql.replace(/^CREATE TABLE\s+(?:"issues"|issues)/i, 'CREATE TABLE issues_sequential')
        .replace(/\bid\s+TEXT\s+PRIMARY KEY\b/i, 'id INTEGER PRIMARY KEY AUTOINCREMENT');
      if (!/id INTEGER PRIMARY KEY AUTOINCREMENT/i.test(definition)) throw new Error("Unexpected legacy issues schema");
      // Only needed while translating child relationships, never for URL lookup.
      db.exec(`CREATE TEMP TABLE issue_id_migration (
        legacyId TEXT PRIMARY KEY,
        issueId INTEGER NOT NULL
      );`);
      const rows = db.query("SELECT id FROM issues ORDER BY createdAt,rowid").all() as { id: string }[];
      const columns = db.query("PRAGMA table_xinfo(issues)").all() as { name: string; hidden: number }[];
      const names = columns.filter((c) => !c.hidden).map((c) => c.name);
      const quoted = names.map((name) => `"${name.replaceAll('"', '""')}"`).join(',');
      db.exec(definition);
      const selection = names.map((name) => name === 'id' || name === 'number' ? '?' : `"${name.replaceAll('"', '""')}"`).join(',');
      const copy = db.query(`INSERT INTO issues_sequential (${quoted}) SELECT ${selection} FROM issues WHERE id=?`);
      for (const [index, row] of rows.entries()) {
        const newId = index + 1;
        copy.run(newId, newId, row.id);
        db.query("INSERT INTO issue_id_migration VALUES (?,?)").run(row.id, newId);
      }
      // Child columns retain TEXT affinity deliberately: API IDs remain strings.
      // A single lookup update avoids collisions with any old decimal identifiers.
      for (const table of ['comments', 'board_issues', 'issue_tagged_users'])
        db.exec(`UPDATE ${table} SET issueId=CAST((SELECT issueId FROM issue_id_migration WHERE legacyId=${table}.issueId) AS TEXT)`);
      // legacy_project_boards is a historical archive, including its UUID selections.
      // Keep it byte-for-byte, along with historical prose; old URLs are unsupported.
      db.exec("DROP TABLE issue_id_migration; DROP TABLE issues; ALTER TABLE issues_sequential RENAME TO issues;");
      for (const object of objects) db.exec(object.sql);
      if (db.query("PRAGMA foreign_key_check").all().length)
        throw new Error("Foreign key violation during sequential issue migration");
      db.query("INSERT INTO migrations VALUES (11)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  if (targetVersion < 12) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=12").get()) return;
    // Additive only: do not invent events for existing content, or reset history.
    db.exec(`
      CREATE TABLE IF NOT EXISTS issue_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        issueId TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        actorId TEXT NOT NULL REFERENCES users(id),
        createdAt TEXT NOT NULL,
        action TEXT NOT NULL,
        changes TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS issue_history_page ON issue_history(issueId,id DESC);
      CREATE TABLE IF NOT EXISTS favorite_projects (
        userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        PRIMARY KEY(userId,projectId)
      );
      INSERT INTO migrations VALUES (12);
    `);
  }).immediate();
  if (targetVersion < 13) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=13").get()) return;
    // Labels are a derived index. Drop unsupported tag syntax without rewriting
    // historical prose, timestamps or history, or converting invalid tag names.
    const rows = db.query("SELECT id,body FROM issues").all() as { id: number; body: string }[];
    for (const row of rows)
      db.query("UPDATE issues SET labels=? WHERE id=?").run(JSON.stringify(extractIssueLabels(row.body)), row.id);
    db.query("INSERT INTO migrations VALUES (13)").run();
  }).immediate();
  if (targetVersion < 14) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=14").get()) return;
    db.exec(`
      ALTER TABLE projects ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private'));
      ALTER TABLE projects ADD COLUMN ownerId TEXT REFERENCES users(id);
      UPDATE projects SET ownerId=(SELECT id FROM users WHERE role='admin' ORDER BY createdAt,id LIMIT 1);
      CREATE TABLE project_members (
        projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY(projectId,userId)
      );
      ALTER TABLE attachments ADD COLUMN uploaderId TEXT REFERENCES users(id);
      CREATE TABLE issue_attachments (
        issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        attachmentId TEXT NOT NULL REFERENCES attachments(id),
        PRIMARY KEY(issueId,attachmentId)
      );
      CREATE INDEX issue_attachments_attachment ON issue_attachments(attachmentId,issueId);
    `);
    // Existing files inherit the current access of issues, including retained
    // comment/body history. Unreferenced legacy files are administrator-only.
    for (const row of db.query("SELECT id,body FROM issues").all() as { id: number; body: string }[])
      retainAttachmentReferences(db, row.id, [row.body]);
    for (const row of db.query("SELECT issueId,body FROM comments").all() as { issueId: number; body: string }[])
      retainAttachmentReferences(db, row.issueId, [row.body]);
    for (const row of db.query("SELECT issueId,changes FROM issue_history").all() as { issueId: number; changes: string }[]) {
      const changes = JSON.parse(row.changes) as { field: string; before: string | null; after: string | null }[];
      retainAttachmentReferences(db, row.issueId, changes.filter((change) => ["body", "comment"].includes(change.field))
        .flatMap((change) => [change.before ?? "", change.after ?? ""]));
    }
    db.query("INSERT INTO migrations VALUES (14)").run();
  }).immediate();
  if (targetVersion < 15) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=15").get()) return;
    // Keep the favorites table as the single source of truth for old clients.
    // Initialize each user's pins in the same project-ID order the legacy API used.
    db.exec(`ALTER TABLE favorite_projects ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
      WITH ordered AS (
        SELECT userId,projectId,ROW_NUMBER() OVER (PARTITION BY userId ORDER BY projectId)-1 AS position
        FROM favorite_projects
      )
      UPDATE favorite_projects SET position=(SELECT position FROM ordered
        WHERE ordered.userId=favorite_projects.userId AND ordered.projectId=favorite_projects.projectId);
      CREATE INDEX favorite_projects_order ON favorite_projects(userId,position,projectId);
      CREATE INDEX issues_project_updated ON issues(projectId,updatedAt);
      INSERT INTO migrations VALUES (15);`);
  }).immediate();
  if (targetVersion < 16) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=16").get()) return;
    db.exec(`ALTER TABLE project_boards ADD COLUMN laneLabels TEXT NOT NULL DEFAULT '{}';
      INSERT INTO migrations VALUES (16);`);
  }).immediate();
  if (targetVersion < 17) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=17").get()) return;
    // Existing issues remain published, with their lifecycle and content intact.
    db.exec(`ALTER TABLE issues ADD COLUMN isDraft INTEGER NOT NULL DEFAULT 0
      CHECK(isDraft IN (0,1) AND (isDraft=0 OR closedAt IS NULL));
      INSERT INTO migrations VALUES (17);`);
  }).immediate();
  if (targetVersion < 18) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=18").get()) return;
    // Store only hashes of credentials. Existing sessions/content are untouched.
    db.exec(`
      CREATE TABLE api_keys (
        id TEXT PRIMARY KEY,
        userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        hash TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        prefix TEXT NOT NULL,
        scopes TEXT NOT NULL,
        source TEXT NOT NULL CHECK(source IN ('manual','cli')),
        createdAt TEXT NOT NULL,
        expiresAt TEXT NOT NULL,
        lastUsedAt TEXT,
        revokedAt TEXT
      );
      CREATE INDEX api_keys_user ON api_keys(userId,createdAt);
      CREATE TABLE device_authorizations (
        hash TEXT PRIMARY KEY,
        userCodeHash TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        scopes TEXT NOT NULL,
        expires INTEGER NOT NULL,
        interval INTEGER NOT NULL DEFAULT 5,
        nextPollAt INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied')),
        userId TEXT REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX device_authorizations_expiry ON device_authorizations(expires);
      INSERT INTO migrations VALUES (18);
    `);
  }).immediate();
  if (targetVersion < 19) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=19").get()) return;
    db.exec(`
      CREATE TABLE plugin_settings (pluginId TEXT PRIMARY KEY, enabled INTEGER NOT NULL, value TEXT NOT NULL, secrets TEXT NOT NULL);
      CREATE TABLE plugin_state (pluginId TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(pluginId,key));
      CREATE TABLE plugin_links (
        pluginId TEXT NOT NULL, issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        externalId TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, status TEXT, tone TEXT NOT NULL,
        PRIMARY KEY(pluginId,issueId,externalId)
      );
      INSERT INTO migrations VALUES (19);
    `);
  }).immediate();
  if (targetVersion < 20) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=20").get()) return;
    db.exec(`
      CREATE TABLE issue_relationships (
        childId INTEGER PRIMARY KEY REFERENCES issues(id),
        parentId INTEGER NOT NULL REFERENCES issues(id),
        CHECK (childId != parentId)
      );
      CREATE INDEX issue_relationships_parent ON issue_relationships(parentId,childId);
      INSERT INTO migrations VALUES (20);
    `);
  }).immediate();
  if (targetVersion < 21) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=21").get()) return;
    db.exec(`
      ALTER TABLE issues ADD COLUMN closeReason TEXT CHECK(closeReason IN ('completed','not_planned','duplicate'));
      ALTER TABLE issues ADD COLUMN duplicateOfId INTEGER REFERENCES issues(id);
      UPDATE issues SET closeReason='completed' WHERE closedAt IS NOT NULL;
      INSERT INTO migrations VALUES (21);
    `);
  }).immediate();
  if (targetVersion < 22) return db;
  // Rebuild only the projects table to remove global slug uniqueness. FK actions
  // must be off outside the transaction, otherwise replacing it deletes children.
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=22").get()) return;
      db.exec(`
        CREATE TABLE workspaces (
          id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
          visibility TEXT NOT NULL CHECK(visibility IN ('public','hidden')),
          createdAt TEXT NOT NULL, nextIssueNumber INTEGER NOT NULL DEFAULT 1
        );
      `);
      // Names are bound values, never SQL interpolation. Configuration applies
      // only when version 22 first runs; reopening never renames a workspace.
      db.query(`INSERT INTO workspaces VALUES ('default',?,?,'public',strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        (SELECT COALESCE(MAX(number),0)+1 FROM issues))`).run(migrationWorkspace.workspaceSlug, migrationWorkspace.workspaceName);
      db.exec(`
        CREATE TABLE workspace_settings (id INTEGER PRIMARY KEY CHECK(id=1), allowUserWorkspaceCreation INTEGER NOT NULL CHECK(allowUserWorkspaceCreation IN (0,1)));
        INSERT INTO workspace_settings VALUES (1,1);
        CREATE TABLE workspace_members (
          workspaceId TEXT NOT NULL REFERENCES workspaces(id), userId TEXT NOT NULL REFERENCES users(id),
          role TEXT NOT NULL CHECK(role IN ('admin','member')),
          defaultAccess TEXT NOT NULL CHECK(defaultAccess IN ('none','read','full')),
          legacyAccess INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(workspaceId,userId)
        );
        INSERT INTO workspace_members SELECT 'default',id,role,'full',1 FROM users;
        -- Compatibility onboarding applies ONLY to the migrated public Default.
        -- Hidden Default and all other workspaces require explicit invitations.
        CREATE TRIGGER users_default_workspace AFTER INSERT ON users
        WHEN (NEW.role='admin' OR EXISTS(SELECT 1 FROM workspaces WHERE id='default' AND visibility='public'))
          AND NOT EXISTS(SELECT 1 FROM workspace_invitations WHERE workspaceId='default' AND email=NEW.email) BEGIN
          INSERT INTO workspace_members VALUES ('default',NEW.id,NEW.role,'full',1);
        END;
        CREATE TABLE workspace_project_access (
          workspaceId TEXT NOT NULL, userId TEXT NOT NULL, projectId TEXT NOT NULL REFERENCES projects(id),
          access TEXT NOT NULL CHECK(access IN ('read','full')),
          FOREIGN KEY(workspaceId,userId) REFERENCES workspace_members(workspaceId,userId) ON DELETE CASCADE,
          PRIMARY KEY(workspaceId,userId,projectId)
        );
        CREATE TABLE verified_account_emails (userId TEXT PRIMARY KEY REFERENCES users(id), email TEXT NOT NULL COLLATE NOCASE);
        INSERT INTO verified_account_emails SELECT id,email FROM users WHERE password IS NOT NULL;
        CREATE TRIGGER local_account_email AFTER INSERT ON users WHEN NEW.password IS NOT NULL BEGIN
          INSERT INTO verified_account_emails VALUES (NEW.id,NEW.email);
        END;
        CREATE TABLE workspace_invitations (
          id TEXT PRIMARY KEY, workspaceId TEXT NOT NULL REFERENCES workspaces(id),
          email TEXT NOT NULL COLLATE NOCASE, defaultAccess TEXT NOT NULL CHECK(defaultAccess IN ('none','read','full')),
          projectAccess TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE(workspaceId,email)
        );
        ALTER TABLE projects ADD COLUMN workspaceId TEXT NOT NULL DEFAULT 'default' REFERENCES workspaces(id);
        ALTER TABLE issues ADD COLUMN workspaceId TEXT NOT NULL DEFAULT 'default' REFERENCES workspaces(id);
        ALTER TABLE attachments ADD COLUMN workspaceId TEXT NOT NULL DEFAULT 'default' REFERENCES workspaces(id);
        DROP INDEX IF EXISTS issues_unlinked_number;
        CREATE UNIQUE INDEX issues_workspace_number ON issues(workspaceId,number);
      `);
      const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name='projects'").get() as { sql: string };
      const objects = db.query("SELECT sql FROM sqlite_schema WHERE tbl_name='projects' AND type IN ('index','trigger') AND sql IS NOT NULL").all() as { sql: string }[];
      db.exec(sql.replace(/^CREATE TABLE\s+(?:"projects"|projects)/i, 'CREATE TABLE projects_workspace')
        .replace(/slug TEXT NOT NULL UNIQUE/i, 'slug TEXT NOT NULL'));
      db.exec(`INSERT INTO projects_workspace SELECT * FROM projects;
        DROP TABLE projects;
        ALTER TABLE projects_workspace RENAME TO projects;`);
      for (const object of objects) db.exec(object.sql);
      db.exec(`
        CREATE UNIQUE INDEX projects_workspace_slug ON projects(workspaceId,slug);
        CREATE TRIGGER issues_workspace_insert BEFORE INSERT ON issues WHEN NEW.projectId IS NOT NULL BEGIN
          SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM projects WHERE id=NEW.projectId AND workspaceId=NEW.workspaceId)
            THEN RAISE(ABORT,'Cross-workspace project') END;
        END;
        CREATE TRIGGER issues_workspace_update BEFORE UPDATE OF projectId,workspaceId ON issues BEGIN
          SELECT CASE WHEN NEW.workspaceId!=OLD.workspaceId OR (NEW.projectId IS NOT NULL AND NOT EXISTS(
            SELECT 1 FROM projects WHERE id=NEW.projectId AND workspaceId=NEW.workspaceId))
            THEN RAISE(ABORT,'Cross-workspace project') END;
        END;
        CREATE TRIGGER projects_workspace_immutable BEFORE UPDATE OF workspaceId ON projects WHEN NEW.workspaceId!=OLD.workspaceId BEGIN
          SELECT RAISE(ABORT,'Workspace is immutable');
        END;
        INSERT INTO migrations VALUES (22);
      `);
      if (db.query("PRAGMA foreign_key_check").all().length) throw new Error("Foreign key violation during workspace migration");
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  if (targetVersion < 23) return db;
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=23").get()) return;
      // External triggers (notably users_default_workspace) reference the rebuilt
      // tables too. Suspend and restore all triggers transactionally so ALTER
      // TABLE never sees a dangling reference, and copying rows has no effects.
      const triggers = db.query("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND sql IS NOT NULL").all() as { name: string; sql: string }[];
      for (const trigger of triggers) db.exec(`DROP TRIGGER "${trigger.name.replaceAll('"', '""')}"`);
      for (const table of ['workspace_members', 'workspace_project_access', 'workspace_invitations']) {
        const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?").get(table) as { sql: string };
        const indexes = db.query("SELECT sql FROM sqlite_schema WHERE tbl_name=? AND type='index' AND sql IS NOT NULL").all(table) as { sql: string }[];
        const accessCheck = table === 'workspace_project_access'
          ? /CHECK\s*\(\s*access\s+IN\s*\('read','full'\)\s*\)/i
          : /CHECK\s*\(\s*defaultAccess\s+IN\s*\('none','read','full'\)\s*\)/i;
        if (!accessCheck.test(sql)) throw new Error(`Unexpected ${table} access constraint`);
        const definition = sql.replace(/^CREATE TABLE\s+(?:"[^"]+"|\w+)/i, `CREATE TABLE ${table}_access`)
          .replace(accessCheck, table === 'workspace_project_access'
            ? "CHECK(access IN ('read','create-issue','read+create-issue','full'))"
            : "CHECK(defaultAccess IN ('none','read','create-issue','read+create-issue','full'))");
        db.exec(definition);
        const columns = db.query(`PRAGMA table_xinfo(${table})`).all() as { name: string; hidden: number }[];
        const names = columns.filter((c) => !c.hidden).map((c) => `"${c.name.replaceAll('"', '""')}"`).join(',');
        db.exec(`INSERT INTO ${table}_access (${names}) SELECT ${names} FROM ${table};
          DROP TABLE ${table}; ALTER TABLE ${table}_access RENAME TO ${table};`);
        for (const index of indexes) db.exec(index.sql);
      }
      db.exec(`ALTER TABLE projects ADD COLUMN creatorId TEXT REFERENCES users(id);
        UPDATE projects SET creatorId=ownerId;`);
      for (const trigger of triggers) db.exec(trigger.sql);
      // IS NOT is NULL-safe: even an unknown historical creator stays immutable.
      db.exec(`CREATE TRIGGER projects_creator_immutable BEFORE UPDATE OF creatorId ON projects
        WHEN NEW.creatorId IS NOT OLD.creatorId BEGIN
          SELECT RAISE(ABORT,'Project creator is immutable');
        END;`);
      if (db.query("PRAGMA foreign_key_check").all().length)
        throw new Error("Foreign key violation during workspace access migration");
      db.query("INSERT INTO migrations VALUES (23)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  if (targetVersion < 24) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=24").get()) return;
    db.exec(`ALTER TABLE project_boards ADD COLUMN defaultFilters TEXT;
      CREATE TABLE personal_boards (
        id TEXT PRIMARY KEY,
        userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        config TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
      CREATE INDEX personal_boards_owner ON personal_boards(userId,workspaceId);
      CREATE TABLE personal_board_cards (
        boardId TEXT NOT NULL REFERENCES personal_boards(id) ON DELETE CASCADE,
        issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        lane TEXT NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY(boardId,issueId)
      );
      INSERT INTO migrations VALUES (24);`);
  }).immediate();
  if (targetVersion < 25) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=25").get()) return;
    db.exec(`CREATE TABLE workspace_boards (
        id TEXT PRIMARY KEY,
        workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        config TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
      CREATE INDEX workspace_boards_workspace ON workspace_boards(workspaceId);
      CREATE TABLE workspace_board_cards (
        boardId TEXT NOT NULL REFERENCES workspace_boards(id) ON DELETE CASCADE,
        issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        lane TEXT NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY(boardId,issueId)
      );
      INSERT INTO migrations VALUES (25);`);
  }).immediate();
  if (targetVersion < 26) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=26").get()) return;
    const projects = db.query("SELECT projectId,customLanes,laneLabels FROM project_boards").all() as { projectId: string; customLanes: string; laneLabels: string }[];
    for (const row of projects) {
      const names = normalizeBoardLaneNames(JSON.parse(row.customLanes), JSON.parse(row.laneLabels));
      db.query("UPDATE project_boards SET customLanes=?,laneLabels=? WHERE projectId=?")
        .run(JSON.stringify(names.customLanes), JSON.stringify(names.laneLabels), row.projectId);
    }
    for (const table of ["personal_boards", "workspace_boards"]) {
      for (const row of db.query(`SELECT id,config FROM ${table}`).all() as { id: string; config: string }[]) {
        const config = JSON.parse(row.config) as { customLanes: BoardLane[]; laneLabels?: Record<string, string> };
        const names = normalizeBoardLaneNames(config.customLanes, config.laneLabels);
        db.query(`UPDATE ${table} SET config=? WHERE id=?`).run(JSON.stringify({ ...config, ...names }), row.id);
      }
    }
    // Placement/filter IDs, revision timestamps and historical events are untouched.
    db.query("INSERT INTO migrations VALUES (26)").run();
  }).immediate();
  if (targetVersion < 27) return db;
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=27").get()) return;
      // Suspend triggers while replacing the grants table and dropping legacy
      // columns. Restore everything except the superseded onboarding trigger.
      const triggers = db.query("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND sql IS NOT NULL").all() as { name: string; sql: string }[];
      for (const trigger of triggers) db.exec(`DROP TRIGGER "${trigger.name.replaceAll('"', '""')}"`);
      const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name='workspace_project_access'").get() as { sql: string };
      const indexes = db.query("SELECT sql FROM sqlite_schema WHERE tbl_name='workspace_project_access' AND type='index' AND sql IS NOT NULL").all() as { sql: string }[];
      const accessCheck = /CHECK\s*\(\s*access\s+IN\s*\('read','create-issue','read\+create-issue','full'\)\s*\)/i;
      if (!accessCheck.test(sql)) throw new Error("Unexpected workspace_project_access constraint");
      db.exec(sql.replace(/^CREATE TABLE\s+(?:"[^"]+"|\w+)/i, "CREATE TABLE workspace_project_access_explicit")
        .replace(accessCheck, "CHECK(access IN ('none','read','create-issue','read+create-issue','full'))"));
      db.exec(`INSERT INTO workspace_project_access_explicit SELECT * FROM workspace_project_access;
        DROP TABLE workspace_project_access;
        ALTER TABLE workspace_project_access_explicit RENAME TO workspace_project_access;`);
      for (const index of indexes) db.exec(index.sql);
      // Materialize only the old private-project denial. Explicit overrides
      // already superseded legacy restrictions and must remain untouched.
      // Administrators bypassed those restrictions, and nonmembers stay absent.
      db.exec(`INSERT INTO workspace_project_access (workspaceId,userId,projectId,access)
        SELECT wm.workspaceId,wm.userId,p.id,'none'
        FROM workspace_members wm JOIN users u ON u.id=wm.userId
        JOIN projects p ON p.workspaceId=wm.workspaceId
        WHERE wm.legacyAccess=1 AND wm.role!='admin' AND u.role!='admin'
          AND p.visibility='private' AND p.ownerId IS NOT wm.userId
          AND NOT EXISTS(SELECT 1 FROM project_members pm WHERE pm.projectId=p.id AND pm.userId=wm.userId)
          AND NOT EXISTS(SELECT 1 FROM workspace_project_access pa WHERE pa.workspaceId=wm.workspaceId AND pa.userId=wm.userId AND pa.projectId=p.id);
        DROP TABLE project_members;
        ALTER TABLE projects DROP COLUMN visibility;
        ALTER TABLE projects DROP COLUMN ownerId;
        ALTER TABLE workspace_members DROP COLUMN legacyAccess;
        CREATE TRIGGER users_default_workspace AFTER INSERT ON users
        WHEN NEW.role='admin' AND EXISTS(SELECT 1 FROM workspaces WHERE id='default') BEGIN
          INSERT INTO workspace_members (workspaceId,userId,role,defaultAccess) VALUES ('default',NEW.id,'admin','full');
        END;`);
      for (const trigger of triggers) if (trigger.name !== "users_default_workspace") db.exec(trigger.sql);
      if (db.query("PRAGMA foreign_key_check").all().length)
        throw new Error("Foreign key violation during explicit project permissions migration");
      db.query("INSERT INTO migrations VALUES (27)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  if (targetVersion < 28) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=28").get()) return;
    // Convert every live relationship to editable source text, including draft
    // and archived endpoints. Historical events and timestamps remain untouched.
    const parents = db.query(`SELECT DISTINCT p.id,p.body,p.title,w.slug FROM issue_relationships r
      JOIN issues p ON p.id=r.parentId JOIN workspaces w ON w.id=p.workspaceId ORDER BY p.id`).all() as
      { id: number; body: string; title: string; slug: string }[];
    for (const parent of parents) {
      const children = db.query(`SELECT c.number FROM issue_relationships r JOIN issues c ON c.id=r.childId
        JOIN issues p ON p.id=r.parentId WHERE r.parentId=? AND c.workspaceId=p.workspaceId ORDER BY c.number`)
        .all(parent.id) as { number: number }[];
      const count = (db.query("SELECT COUNT(*) AS n FROM issue_relationships WHERE parentId=?").get(parent.id) as { n: number }).n;
      if (children.length !== count) throw new Error("Cannot migrate cross-workspace issue relationship");
      const context = { baseUrl: "https://migration.invalid", workspaceSlug: parent.slug };
      const existing = new Set(extractDependencyNumbers(parent.body, context));
      const missing = children.map((child) => child.number).filter((number) => !existing.has(number));
      if (!missing.length) continue;
      const directive = `Depends on ${missing.map((number) => `!${number}`).join(", ")}`;
      const containsAll = (body: string) => {
        const parsed = new Set(extractDependencyNumbers(body, context));
        return children.every((child) => parsed.has(child.number));
      };
      let body = `${parent.body}\n\n${directive}\n`;
      if (!containsAll(body)) {
        // An unclosed fence/HTML block can swallow appended text. Insert after
        // a leading title heading when possible, otherwise prepend the directive.
        // Neither fallback changes or removes any original body bytes.
        const heading = /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+[^\r\n]*(?:\r?\n|$)/.exec(parent.body)
          ?? /^(?:[ \t]*\r?\n)* {0,3}\S[^\r\n]*\r?\n {0,3}(?:=+|-+)[ \t]*(?:\r?\n|$)/.exec(parent.body);
        body = heading
          ? `${heading[0]}\n\n${directive}\n\n${parent.body.slice(heading[0].length)}`
          : `${directive}\n\n${parent.body}`;
      }
      if (!containsAll(body)) throw new Error("Could not preserve issue dependencies during migration");
      db.query("UPDATE issues SET body=? WHERE id=?").run(body, parent.id);
    }
    // Dropping the table also removes its live parent index, not history rows.
    db.exec("DROP TABLE issue_relationships");
    db.exec(`CREATE TABLE dependency_canvases (
      workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rootIds TEXT NOT NULL DEFAULT '[]',
      positions TEXT NOT NULL DEFAULT '{}',
      revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
      PRIMARY KEY(workspaceId,userId)
    ); INSERT INTO migrations VALUES (28);`);
  }).immediate();
  if (targetVersion < 29) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=29").get()) return;
    db.exec(`ALTER TABLE dependency_canvases ADD COLUMN hiddenIds TEXT NOT NULL DEFAULT '[]';
      INSERT INTO migrations VALUES (29);`);
  }).immediate();
  if (targetVersion < 30) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=30").get()) return;
    db.exec(`ALTER TABLE project_boards ADD COLUMN laneTriggers TEXT NOT NULL DEFAULT '{}';
      CREATE TABLE personal_board_synced_cards (
        boardId TEXT NOT NULL REFERENCES personal_boards(id) ON DELETE CASCADE,
        issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        lane TEXT NOT NULL, position INTEGER NOT NULL,
        PRIMARY KEY(boardId,issueId)
      );
      CREATE TABLE workspace_board_synced_cards (
        boardId TEXT NOT NULL REFERENCES workspace_boards(id) ON DELETE CASCADE,
        issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        lane TEXT NOT NULL, position INTEGER NOT NULL,
        PRIMARY KEY(boardId,issueId)
      );
      INSERT INTO migrations VALUES (30);`);
  }).immediate();
  if (targetVersion < 31) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=31").get()) return;
    // Ownership is optional and independent of membership roles. Existing
    // workspaces and all saved permissions remain unchanged on upgrade.
    db.exec(`ALTER TABLE workspaces ADD COLUMN ownerId TEXT REFERENCES users(id);
      CREATE TRIGGER workspace_owner_insert BEFORE INSERT ON workspaces WHEN NEW.ownerId IS NOT NULL BEGIN
        SELECT RAISE(ABORT,'Add owner as a workspace member before assigning ownership');
      END;
      CREATE TRIGGER workspace_owner_update BEFORE UPDATE OF ownerId ON workspaces
      WHEN NEW.ownerId IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM workspace_members WHERE workspaceId=NEW.id AND userId=NEW.ownerId) BEGIN
        SELECT RAISE(ABORT,'Owner must be a workspace member');
      END;
      CREATE TRIGGER workspace_owner_member_delete BEFORE DELETE ON workspace_members
      WHEN EXISTS(SELECT 1 FROM workspaces WHERE id=OLD.workspaceId AND ownerId=OLD.userId) BEGIN
        SELECT RAISE(ABORT,'Clear or transfer workspace ownership before removing its owner');
      END;
      CREATE TRIGGER workspace_owner_member_update BEFORE UPDATE OF workspaceId,userId ON workspace_members
      WHEN (NEW.workspaceId IS NOT OLD.workspaceId OR NEW.userId IS NOT OLD.userId)
        AND EXISTS(SELECT 1 FROM workspaces WHERE id=OLD.workspaceId AND ownerId=OLD.userId) BEGIN
        SELECT RAISE(ABORT,'Clear or transfer workspace ownership before removing its owner');
      END;
      INSERT INTO migrations VALUES (31);`);
  }).immediate();
  if (targetVersion < 32) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=32").get()) return;
    db.exec(`ALTER TABLE issues ADD COLUMN deadlineAt TEXT;
      INSERT INTO migrations VALUES (32);`);
  }).immediate();
  if (targetVersion < 33) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=33").get()) return;
    db.exec(`ALTER TABLE projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
      INSERT INTO migrations VALUES (33);`);
  }).immediate();
  if (targetVersion < 34) return db;
  db.transaction(() => {
    if (db.query("SELECT version FROM migrations WHERE version=34").get()) return;
    // One canonical metadata/content store. Compatibility names below are SQL
    // views, not shadow copies; no endpoint can keep writing the retired stores.
    db.exec(`CREATE TABLE views (
      id TEXT PRIMARY KEY,
      workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('board','canvas')),
      visibility TEXT NOT NULL CHECK(visibility IN ('private','workspace')),
      ownerId TEXT REFERENCES users(id) ON DELETE CASCADE,
      config TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK(revision>=0),
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      legacyCanvasUserId TEXT REFERENCES users(id) ON DELETE CASCADE,
      CHECK(visibility!='private' OR ownerId IS NOT NULL),
      CHECK(legacyCanvasUserId IS NULL OR (kind='canvas' AND visibility='private' AND ownerId=legacyCanvasUserId)),
      UNIQUE(workspaceId,legacyCanvasUserId)
    );
    CREATE INDEX views_workspace ON views(workspaceId,visibility,ownerId);
    CREATE TABLE view_board_cards (
      boardId TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
      issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      lane TEXT NOT NULL, position INTEGER NOT NULL,
      PRIMARY KEY(boardId,issueId)
    );
    CREATE TABLE view_board_synced_cards (
      boardId TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
      issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      lane TEXT NOT NULL, position INTEGER NOT NULL,
      PRIMARY KEY(boardId,issueId)
    );
    INSERT INTO views (id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt)
      SELECT id,workspaceId,name,'board','private',userId,config,revision,createdAt,updatedAt FROM personal_boards;
    INSERT INTO views (id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt)
      SELECT id,workspaceId,name,'board','workspace',NULL,config,revision,createdAt,updatedAt FROM workspace_boards;
    INSERT INTO view_board_cards SELECT * FROM personal_board_cards;
    INSERT INTO view_board_cards SELECT * FROM workspace_board_cards;
    INSERT INTO view_board_synced_cards SELECT * FROM personal_board_synced_cards;
    INSERT INTO view_board_synced_cards SELECT * FROM workspace_board_synced_cards;`);
    const time = new Date().toISOString();
    for (const row of db.query("SELECT * FROM dependency_canvases").all() as { workspaceId: string; userId: string; rootIds: string; hiddenIds: string; positions: string; revision: number }[]) {
      db.query(`INSERT INTO views (id,workspaceId,name,kind,visibility,ownerId,config,revision,createdAt,updatedAt,legacyCanvasUserId)
        VALUES (?,?,'Dependency canvas','canvas','private',?,?,?,?,?,?)`).run(
        crypto.randomUUID(), row.workspaceId, row.userId,
        JSON.stringify({ rootIds: JSON.parse(row.rootIds), hiddenIds: JSON.parse(row.hiddenIds), positions: JSON.parse(row.positions) }),
        row.revision, time, time, row.userId);
    }
    db.exec(`DROP TABLE personal_board_cards;
      DROP TABLE workspace_board_cards;
      DROP TABLE personal_board_synced_cards;
      DROP TABLE workspace_board_synced_cards;
      DROP TABLE personal_boards;
      DROP TABLE workspace_boards;
      DROP TABLE dependency_canvases;
      CREATE VIEW personal_boards AS SELECT id,ownerId AS userId,workspaceId,name,config,revision,createdAt,updatedAt
        FROM views WHERE kind='board' AND visibility='private';
      CREATE VIEW workspace_boards AS SELECT id,workspaceId,name,config,revision,createdAt,updatedAt
        FROM views WHERE kind='board' AND visibility='workspace';
      CREATE VIEW personal_board_cards AS SELECT c.* FROM view_board_cards c JOIN views v ON v.id=c.boardId WHERE v.visibility='private';
      CREATE VIEW workspace_board_cards AS SELECT c.* FROM view_board_cards c JOIN views v ON v.id=c.boardId WHERE v.visibility='workspace';
      CREATE VIEW personal_board_synced_cards AS SELECT c.* FROM view_board_synced_cards c JOIN views v ON v.id=c.boardId WHERE v.visibility='private';
      CREATE VIEW workspace_board_synced_cards AS SELECT c.* FROM view_board_synced_cards c JOIN views v ON v.id=c.boardId WHERE v.visibility='workspace';
      CREATE VIEW dependency_canvases AS SELECT workspaceId,legacyCanvasUserId AS userId,
        json_extract(config,'$.rootIds') AS rootIds,json_extract(config,'$.positions') AS positions,revision,
        json_extract(config,'$.hiddenIds') AS hiddenIds FROM views WHERE legacyCanvasUserId IS NOT NULL;`);
    for (const table of ["workspace_members", "workspace_invitations"]) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN viewScope TEXT NOT NULL DEFAULT 'selected' CHECK(viewScope IN ('all','selected'));
        ALTER TABLE ${table} ADD COLUMN viewPermission TEXT NOT NULL DEFAULT 'read' CHECK(viewPermission IN ('read','write'));
        ALTER TABLE ${table} ADD COLUMN viewIds TEXT NOT NULL DEFAULT '[]';
        UPDATE ${table} SET viewScope='all',viewPermission='write';`);
    }
    // Re-sharing or recreating an ID must never resurrect a selected grant.
    for (const event of ["DELETE", "UPDATE OF visibility"]) {
      const update = event.startsWith("UPDATE");
      db.exec(`CREATE TRIGGER views_revoke_grants_${update ? "private" : "delete"} AFTER ${event} ON views
        ${update ? "WHEN NEW.visibility='private' AND OLD.visibility='workspace'" : ""} BEGIN
        UPDATE workspace_members SET viewIds=(SELECT json_group_array(value) FROM json_each(viewIds) WHERE value!=OLD.id)
          WHERE workspaceId=OLD.workspaceId AND EXISTS(SELECT 1 FROM json_each(viewIds) WHERE value=OLD.id);
        UPDATE workspace_invitations SET viewIds=(SELECT json_group_array(value) FROM json_each(viewIds) WHERE value!=OLD.id)
          WHERE workspaceId=OLD.workspaceId AND EXISTS(SELECT 1 FROM json_each(viewIds) WHERE value=OLD.id);
      END;`);
    }
    if (db.query("PRAGMA foreign_key_check").all().length) throw new Error("Foreign key violation during unified view migration");
    db.query("INSERT INTO migrations VALUES (34)").run();
  }).immediate();
  if (targetVersion < 35) return db;
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=35").get()) return;
      // Widen only the kind constraint. Suspend dependent aliases and triggers
      // during replacement: dropping the old table must not clear view grants or
      // cascade card placements. All IDs, config bytes and revisions stay intact.
      const aliases = db.query("SELECT name,sql FROM sqlite_schema WHERE type='view' AND sql IS NOT NULL").all() as { name: string; sql: string }[];
      const triggers = db.query("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND sql IS NOT NULL").all() as { name: string; sql: string }[];
      const indexes = db.query("SELECT sql FROM sqlite_schema WHERE type='index' AND tbl_name='views' AND sql IS NOT NULL").all() as { sql: string }[];
      const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name='views'").get() as { sql: string };
      const check = /CHECK\s*\(kind IN \('board','canvas'\)\)/;
      if (!check.test(sql)) throw new Error("Unexpected view kind constraint");
      for (const { name } of triggers) db.exec(`DROP TRIGGER "${name.replaceAll('"', '""')}"`);
      for (const { name } of aliases) db.exec(`DROP VIEW "${name.replaceAll('"', '""')}"`);
      db.exec(sql.replace(/^CREATE TABLE\s+(?:"views"|views)/, "CREATE TABLE views_table_kind")
        .replace(check, "CHECK(kind IN ('board','canvas','table'))"));
      db.exec(`INSERT INTO views_table_kind SELECT * FROM views;
        DROP TABLE views;
        ALTER TABLE views_table_kind RENAME TO views;`);
      for (const { sql } of indexes) db.exec(sql);
      for (const { sql } of aliases) db.exec(sql);
      for (const { sql } of triggers) db.exec(sql);
      if (db.query("PRAGMA foreign_key_check").all().length) throw new Error("Foreign key violation during table view migration");
      db.query("INSERT INTO migrations VALUES (35)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  if (targetVersion < 36) return db;
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=36").get()) return;
      // Plugins belong to workspaces: each workspace has its own settings,
      // credentials and state. External links stay keyed by issue, whose
      // workspace decides whether they show. The instance-wide tables are
      // dropped, so an older application fails at startup instead of
      // running one workspace's configuration for every workspace.
      db.exec(`CREATE TABLE workspace_plugin_settings (
          workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          pluginId TEXT NOT NULL,
          enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
          value TEXT NOT NULL,
          secrets TEXT NOT NULL,
          PRIMARY KEY(workspaceId,pluginId)
        );
        CREATE TABLE workspace_plugin_state (
          workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          pluginId TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          PRIMARY KEY(workspaceId,pluginId,key)
        );`);
      migratePluginsToWorkspaces(db);
      db.exec(`DROP TABLE plugin_settings;
        DROP TABLE plugin_state;`);
      if (db.query("PRAGMA foreign_key_check").all().length) throw new Error("Foreign key violation during workspace plugin migration");
      db.query("INSERT INTO migrations VALUES (36)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  if (targetVersion < 37) return db;
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=37").get()) return;
      // Additive only: notifications start with activity after the upgrade; no
      // existing issue, comment, history row or timestamp changes. Events point at
      // the history rows they summarize instead of copying issue content.
      db.exec(`CREATE TABLE notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
          actorId TEXT NOT NULL REFERENCES users(id),
          reason TEXT NOT NULL CHECK(reason IN ('mention','participant')),
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          sequence INTEGER NOT NULL,
          readAt TEXT
        );
        CREATE UNIQUE INDEX notifications_sequence ON notifications(sequence);
        CREATE INDEX notifications_user_activity ON notifications(userId,updatedAt DESC,id DESC);
        CREATE INDEX notifications_user_sequence ON notifications(userId,sequence);
        CREATE INDEX notifications_user_issue ON notifications(userId,issueId,updatedAt DESC);
        CREATE TABLE notification_events (
          notificationId INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
          historyId INTEGER NOT NULL REFERENCES issue_history(id) ON DELETE CASCADE,
          mention INTEGER NOT NULL DEFAULT 0 CHECK(mention IN (0,1)),
          PRIMARY KEY(notificationId,historyId)
        );
        CREATE INDEX notification_events_history ON notification_events(historyId);
        CREATE TABLE notification_sequence (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
        INSERT INTO notification_sequence VALUES (1,0);
        INSERT INTO migrations VALUES (37);`);
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  if (targetVersion < 38) return db;
  try {
    db.transaction(() => {
      if (!db.query("SELECT version FROM migrations WHERE version=38").get()) {
        // Additive only: a content revision counter maintained by triggers, so
        // derived data can be cached until issue or comment content changes.
        // No existing row, index or trigger changes.
        createContentRevision(db);
        db.exec("INSERT INTO migrations VALUES (38)");
      }
      // A later migration that rebuilds issues, comments or workspaces drops
      // their triggers; recreate any that are missing on every open.
      ensureContentRevisionTriggers(db);
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  if (targetVersion < 39) return db;
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=39").get()) return;
      // Additive only: every existing issue starts at rank 0. Votes change only
      // this counter, never content, timestamps, history or the content revision.
      db.exec(`ALTER TABLE issues ADD COLUMN rank INTEGER NOT NULL DEFAULT 0;
        INSERT INTO migrations VALUES (39);`);
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  if (targetVersion < 40) return db;
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=40").get()) return;
      migrateProjectRoles(db);
      if (db.query("PRAGMA foreign_key_check").all().length) throw new Error("Foreign key violation during project roles migration");
      db.query("INSERT INTO migrations VALUES (40)").run();
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  db.exec("PRAGMA foreign_keys=ON");
  if (targetVersion < 41) return db;
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=41").get()) return;
      // Additive only: a workspace's plugin is enabled for all of its members,
      // as every existing configuration stays, or only for selected members.
      // Leaving the workspace ends a selection, so an invitation back never
      // silently restores it. No setting, credential, state or link changes.
      db.exec(`ALTER TABLE workspace_plugin_settings ADD COLUMN memberScope TEXT NOT NULL DEFAULT 'all' CHECK(memberScope IN ('all','selected'));
        CREATE TABLE workspace_plugin_members (
          workspaceId TEXT NOT NULL,
          pluginId TEXT NOT NULL,
          userId TEXT NOT NULL,
          PRIMARY KEY(workspaceId,pluginId,userId),
          FOREIGN KEY(workspaceId,pluginId) REFERENCES workspace_plugin_settings(workspaceId,pluginId) ON DELETE CASCADE,
          FOREIGN KEY(workspaceId,userId) REFERENCES workspace_members(workspaceId,userId) ON DELETE CASCADE
        );
        CREATE INDEX workspace_plugin_members_user ON workspace_plugin_members(workspaceId,userId);
        INSERT INTO migrations VALUES (41);`);
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  if (targetVersion < 42) return db;
  try {
    db.transaction(() => {
      if (db.query("SELECT version FROM migrations WHERE version=42").get()) return;
      // Additive only: badges, links, buttons and metadata that tools attach to
      // issues (shared/annotations.ts). Each belongs to one issue, owned by a source
      // and named by a key within it, and goes with the issue when it is deleted.
      // Annotations are not issue content: no trigger, timestamp or history changes.
      db.exec(`CREATE TABLE issue_annotations (
          issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
          source TEXT NOT NULL,
          key TEXT NOT NULL,
          kind TEXT NOT NULL CHECK(kind IN ('badge','link','button','metadata')),
          label TEXT NOT NULL,
          status TEXT,
          tone TEXT NOT NULL DEFAULT 'neutral' CHECK(tone IN ('neutral','info','success','warning','danger')),
          url TEXT,
          description TEXT,
          value TEXT,
          createdById TEXT REFERENCES users(id),
          createdAt TEXT NOT NULL,
          updatedById TEXT REFERENCES users(id),
          updatedAt TEXT NOT NULL,
          PRIMARY KEY(issueId,source,key),
          CHECK((kind='metadata') = (value IS NOT NULL))
        );
        INSERT INTO migrations VALUES (42);`);
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

/**
 * Migration 40: project owners, editors and edit-access requests.
 *
 * Each project's owner starts as its creator when the creator still has Full
 * permissions on it as a member of its workspace: exactly the people who could
 * manage a project's board before. Other projects start without an owner. No
 * membership, permission grant, board, issue or existing notification changes.
 *
 * Notifications are rebuilt so that a notification can be about a project
 * instead of an issue (edit-access requests and their answers, new editors and
 * owners). Every existing row keeps its ID, sequence, times and read state, and
 * IDs are never reused: the AUTOINCREMENT counter is carried over.
 */
function migrateProjectRoles(db: Database) {
  db.exec(`ALTER TABLE projects ADD COLUMN ownerId TEXT REFERENCES users(id);
    UPDATE projects SET ownerId=creatorId WHERE creatorId IS NOT NULL AND EXISTS(
      SELECT 1 FROM workspace_members wm JOIN users u ON u.id=wm.userId
      WHERE wm.workspaceId=projects.workspaceId AND wm.userId=projects.creatorId AND (
        u.role='admin' OR wm.role='admin'
        OR EXISTS(SELECT 1 FROM workspaces w WHERE w.id=wm.workspaceId AND w.ownerId=wm.userId)
        OR COALESCE((SELECT pa.access FROM workspace_project_access pa
          WHERE pa.workspaceId=wm.workspaceId AND pa.userId=wm.userId AND pa.projectId=projects.id), wm.defaultAccess)='full'));
    CREATE TABLE project_editors (
      projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      addedById TEXT REFERENCES users(id),
      addedAt TEXT NOT NULL,
      PRIMARY KEY(projectId,userId)
    );
    CREATE INDEX project_editors_user ON project_editors(userId);
    CREATE TABLE project_access_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','withdrawn')),
      createdAt TEXT NOT NULL,
      decidedById TEXT REFERENCES users(id),
      decidedAt TEXT,
      CHECK((status='pending') = (decidedAt IS NULL))
    );
    CREATE UNIQUE INDEX project_access_requests_pending ON project_access_requests(projectId,userId) WHERE status='pending';
    CREATE INDEX project_access_requests_project ON project_access_requests(projectId,status,createdAt);
    -- Owners and editors are members of the project's workspace.
    CREATE TRIGGER projects_owner_insert BEFORE INSERT ON projects
    WHEN NEW.ownerId IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM workspace_members WHERE workspaceId=NEW.workspaceId AND userId=NEW.ownerId) BEGIN
      SELECT RAISE(ABORT,'Project owner must be a workspace member');
    END;
    CREATE TRIGGER projects_owner_update BEFORE UPDATE OF ownerId ON projects
    WHEN NEW.ownerId IS NOT NULL AND NEW.ownerId IS NOT OLD.ownerId AND NOT EXISTS(
      SELECT 1 FROM workspace_members WHERE workspaceId=NEW.workspaceId AND userId=NEW.ownerId) BEGIN
      SELECT RAISE(ABORT,'Project owner must be a workspace member');
    END;
    CREATE TRIGGER project_editors_member BEFORE INSERT ON project_editors
    WHEN NOT EXISTS(SELECT 1 FROM projects p JOIN workspace_members wm ON wm.workspaceId=p.workspaceId AND wm.userId=NEW.userId
      WHERE p.id=NEW.projectId) BEGIN
      SELECT RAISE(ABORT,'Project editors must be workspace members');
    END;
    -- Leaving a workspace ends the member's project roles and pending requests there,
    -- so an invitation back never silently restores them.
    CREATE TRIGGER workspace_member_project_roles AFTER DELETE ON workspace_members BEGIN
      UPDATE projects SET ownerId=NULL,revision=revision+1 WHERE workspaceId=OLD.workspaceId AND ownerId=OLD.userId;
      DELETE FROM project_editors WHERE userId=OLD.userId
        AND projectId IN (SELECT id FROM projects WHERE workspaceId=OLD.workspaceId);
      DELETE FROM project_access_requests WHERE userId=OLD.userId AND status='pending'
        AND projectId IN (SELECT id FROM projects WHERE workspaceId=OLD.workspaceId);
    END;`);
  const { sql } = db.query("SELECT sql FROM sqlite_schema WHERE type='table' AND name='notifications'").get() as { sql: string };
  if (!/issueId INTEGER NOT NULL REFERENCES issues\(id\) ON DELETE CASCADE/.test(sql) || !/CHECK\(reason IN \('mention','participant'\)\)/.test(sql))
    throw new Error("Unexpected notifications table definition");
  const indexes = db.query("SELECT sql FROM sqlite_schema WHERE type='index' AND tbl_name='notifications' AND sql IS NOT NULL").all() as { sql: string }[];
  const counter = db.query("SELECT seq FROM sqlite_sequence WHERE name='notifications'").get() as { seq: number } | null;
  db.exec(`CREATE TABLE notifications_with_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'issue'
        CHECK(kind IN ('issue','access_requested','access_approved','access_declined','editor_added','owner_assigned')),
      issueId INTEGER REFERENCES issues(id) ON DELETE CASCADE,
      projectId TEXT REFERENCES projects(id) ON DELETE CASCADE,
      requestId INTEGER REFERENCES project_access_requests(id) ON DELETE CASCADE,
      actorId TEXT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL CHECK(reason IN ('mention','participant','project')),
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      readAt TEXT,
      CHECK((kind='issue' AND issueId IS NOT NULL AND projectId IS NULL AND requestId IS NULL AND reason IN ('mention','participant'))
        OR (kind!='issue' AND issueId IS NULL AND projectId IS NOT NULL AND reason='project'))
    );
    INSERT INTO notifications_with_projects (id,userId,kind,issueId,actorId,reason,createdAt,updatedAt,sequence,readAt)
      SELECT id,userId,'issue',issueId,actorId,reason,createdAt,updatedAt,sequence,readAt FROM notifications;
    DROP TABLE notifications;
    ALTER TABLE notifications_with_projects RENAME TO notifications;`);
  for (const index of indexes) db.exec(index.sql);
  db.exec("CREATE INDEX notifications_request ON notifications(requestId) WHERE requestId IS NOT NULL");
  if (counter) {
    db.query("DELETE FROM sqlite_sequence WHERE name='notifications'").run();
    db.query("INSERT INTO sqlite_sequence(name,seq) VALUES ('notifications',MAX(?,(SELECT COALESCE(MAX(id),0) FROM notifications)))").run(counter.seq);
  }
}
