import type { Database } from "bun:sqlite";

/**
 * Migration 38: a counter that advances whenever issue or comment content that
 * derived data (such as inherited deadlines) is computed from changes. Caches
 * key on it instead of SQLite's change counter, which every write advances,
 * including plugin state, sessions and API-key use, and identical rewrites.
 *
 * Triggers cover every writer, including other connections and cascading
 * deletes. Column lists name exactly the content read by derived data; issue
 * moves between projects, timestamps and board placement leave it unchanged.
 * Rebuilding one of these tables drops its triggers, so they are recreated
 * whenever the database opens (see ensureContentRevisionTriggers).
 */
const bump = "BEGIN UPDATE content_revision SET value=value+1 WHERE id=1; END";
const triggers = [
  `CREATE TRIGGER IF NOT EXISTS content_revision_issue_insert AFTER INSERT ON issues ${bump}`,
  `CREATE TRIGGER IF NOT EXISTS content_revision_issue_delete AFTER DELETE ON issues ${bump}`,
  `CREATE TRIGGER IF NOT EXISTS content_revision_issue_update AFTER UPDATE OF workspaceId,number,title,body,isDraft,closedAt,deadlineAt ON issues ${bump}`,
  `CREATE TRIGGER IF NOT EXISTS content_revision_comment_insert AFTER INSERT ON comments ${bump}`,
  `CREATE TRIGGER IF NOT EXISTS content_revision_comment_delete AFTER DELETE ON comments ${bump}`,
  `CREATE TRIGGER IF NOT EXISTS content_revision_comment_update AFTER UPDATE OF issueId,body ON comments ${bump}`,
  // Issue references are parsed relative to the workspace's slug.
  `CREATE TRIGGER IF NOT EXISTS content_revision_workspace_slug AFTER UPDATE OF slug ON workspaces ${bump}`,
];

export const CONTENT_REVISION_TRIGGER_NAMES = triggers.map((sql) => /EXISTS (\S+)/.exec(sql)![1]!);

export function createContentRevision(db: Database) {
  db.exec("CREATE TABLE content_revision (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL); INSERT INTO content_revision VALUES (1,0);");
  ensureContentRevisionTriggers(db);
}

export function ensureContentRevisionTriggers(db: Database) {
  for (const sql of triggers) db.exec(sql);
}

export function contentRevision(db: Database): number {
  return (db.query("SELECT value FROM content_revision WHERE id=1").get() as { value: number }).value;
}
