import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./db";
import { CONTENT_REVISION_TRIGGER_NAMES, contentRevision } from "./content-revision";

const timestamp = "2026-01-01T00:00:00.000Z";
let directory: string;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "threadline-content-revision-")); });
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function seed(path: string) {
  const db = openDatabase(path, 37);
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('owner','Owner','owner@test.invalid','member',?)").run(timestamp);
  db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId) VALUES ('p1','one','One','',?,'default')").run(timestamp);
  db.query("INSERT INTO issues(workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES ('default',1,'p1','Keep','# Keep\n\nDepends on !2','backlog','none','[]','owner',?,?,0)").run(timestamp, timestamp);
  db.query("INSERT INTO comments(id,issueId,authorId,body,createdAt,updatedAt) VALUES ('c1',1,'owner','A comment',?,?)").run(timestamp, timestamp);
  const snapshot = (["issues", "comments", "projects", "users", "workspaces"] as const)
    .map((table) => db.query(`SELECT * FROM ${table} ORDER BY rowid`).all());
  db.close();
  return snapshot;
}

test("migration 38 adds the content revision without changing existing data and is idempotent", () => {
  const path = join(directory, "schema37.sqlite");
  const before = seed(path);
  // Stop at 38: later migrations add issue columns of their own.
  let db = openDatabase(path, 38);
  expect((["issues", "comments", "projects", "users", "workspaces"] as const).map((table) => db.query(`SELECT * FROM ${table} ORDER BY rowid`).all())).toEqual(before);
  expect(contentRevision(db)).toBe(0);
  expect(db.query("SELECT version FROM migrations WHERE version=38").get()).toEqual({ version: 38 });
  const triggers = () => (db.query("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'content_revision_%' ORDER BY name").all() as { name: string }[]).map((row) => row.name);
  expect(triggers()).toEqual([...CONTENT_REVISION_TRIGGER_NAMES].sort());
  db.close(); db = openDatabase(path);
  expect(contentRevision(db)).toBe(0);
  expect(db.query("SELECT COUNT(*) AS count FROM migrations WHERE version=38").get()).toEqual({ count: 1 });
  // A later migration that rebuilds a table drops its triggers: opening restores them.
  db.exec("DROP TRIGGER content_revision_issue_update; DROP TRIGGER content_revision_comment_insert");
  db.close(); db = openDatabase(path);
  expect(triggers()).toEqual([...CONTENT_REVISION_TRIGGER_NAMES].sort());
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  db.close();
});

test("only issue and comment content advances the revision", () => {
  const path = join(directory, "revision.sqlite");
  seed(path);
  const db = openDatabase(path);
  const advances = (sql: string, ...params: (string | number | null)[]) => {
    const before = contentRevision(db);
    db.query(sql).run(...params);
    return contentRevision(db) - before;
  };
  // Content that relationships, deadlines and references are derived from.
  expect(advances("UPDATE issues SET body='# Keep' WHERE id=1")).toBe(1);
  expect(advances("UPDATE issues SET title='Kept' WHERE id=1")).toBe(1);
  expect(advances("UPDATE issues SET deadlineAt=? WHERE id=1", "2027-01-01T00:00:00.000Z")).toBe(1);
  expect(advances("UPDATE issues SET closedAt=? WHERE id=1", timestamp)).toBe(1);
  expect(advances("UPDATE issues SET isDraft=0 WHERE id=1")).toBe(1);
  expect(advances("UPDATE comments SET body='Edited' WHERE id='c1'")).toBe(1);
  expect(advances("INSERT INTO comments(id,issueId,authorId,body,createdAt,updatedAt) VALUES ('c2',1,'owner','Second',?,?)", timestamp, timestamp)).toBe(1);
  expect(advances("DELETE FROM comments WHERE id='c2'")).toBe(1);
  expect(advances("UPDATE workspaces SET slug='renamed' WHERE id='default'")).toBe(1);
  expect(advances("INSERT INTO issues(workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES ('default',2,NULL,'Two','# Two','backlog','none','[]','owner',?,?,0)", timestamp, timestamp)).toBe(1);
  db.query("INSERT INTO comments(id,issueId,authorId,body,createdAt,updatedAt) VALUES ('c3',(SELECT id FROM issues WHERE number=2),'owner','On two',?,?)").run(timestamp, timestamp);
  expect(advances("DELETE FROM comments WHERE id='c3'")).toBe(1);
  expect(advances("DELETE FROM issues WHERE number=2")).toBe(1);

  // Everything else leaves derived data valid.
  expect(advances("UPDATE issues SET updatedAt=? WHERE id=1", "2026-02-01T00:00:00.000Z")).toBe(0);
  expect(advances("UPDATE issues SET projectId=NULL WHERE id=1")).toBe(0);
  expect(advances("UPDATE comments SET updatedAt=? WHERE id='c1'", "2026-02-01T00:00:00.000Z")).toBe(0);
  expect(advances("UPDATE workspaces SET name='Renamed' WHERE id='default'")).toBe(0);
  expect(advances("INSERT INTO workspace_plugin_state VALUES ('default','r5d','feed','{}')")).toBe(0);
  expect(advances("INSERT INTO sessions VALUES ('hash','owner',1)")).toBe(0);
  db.close();
});
