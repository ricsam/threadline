import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { NOTIFICATION_RETENTION } from "./notifications";
import type { IssueNotification, NotificationPage, NotificationUpdates, UserNotification } from "../shared/notifications";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
let directory: string;
let app: ReturnType<typeof createApp>;
let alice: string, bob: string, carol: string, dave: string;
const keys = new Map<string, string>();
const readKeys = new Map<string, string>();
let project: string;
const timestamp = "2026-01-01T00:00:00.000Z";
const workspace = "test-workspace";

function member(name: string, defaultAccess = "full") {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@example.test`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member',?)").run(id, defaultAccess);
  for (const [map, scopes] of [[keys, ["read", "write"]], [readKeys, ["read"]]] as const) {
    const value = `tlk_${randomBytes(32).toString("base64url")}`;
    app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
      .run(randomUUID(), id, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(scopes), timestamp, "2099-01-01T00:00:00.000Z");
    map.set(id, value);
  }
  return id;
}
const mention = (userId: string, name: string) => `[@${name}](mention:${userId})`;
async function request<T = any>(as: string, path: string, method = "GET", body?: unknown, key = keys.get(as)!) {
  const response = await app.request(path, {
    method, headers: { Authorization: `Bearer ${key}`, "X-Workspace-Slug": workspace, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json() as T };
}
async function ok<T = any>(as: string, path: string, method = "GET", body?: unknown) {
  const result = await request<T>(as, path, method, body);
  if (result.status !== 200) throw new Error(`${method} ${path} → ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}
const create = async (as: string, body: string, extra: Record<string, unknown> = {}) =>
  (await ok(as, "/api/issues", "POST", { body, projectId: project, ...extra })).issue as { id: string; number: number; updatedAt: string };
const comment = async (as: string, issueId: string, body: string) => (await ok(as, `/api/issues/${issueId}/comments`, "POST", { body })).comment as { id: string; updatedAt: string };
// Without include=projects every notification is about an issue.
const inbox = (as: string, query = "") => ok<Omit<NotificationPage, "notifications"> & { notifications: IssueNotification[] }>(as, `/api/notifications${query}`);
const titles = async (as: string) => (await inbox(as)).notifications.map((item) => item.title);
/** Make the person's newest notification older than the coalescing window. */
function age(userId: string) {
  app.db.query("UPDATE notifications SET updatedAt='2020-01-01T00:00:00.000Z' WHERE userId=?").run(userId);
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-notifications-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 23).toString("base64"),
    migrationWorkspaceSlug: workspace, migrationWorkspaceName: "Test workspace", pluginDefinitions: [] });
  alice = member("Alice"); bob = member("Bob"); carol = member("Carol"); dave = member("Dave");
  project = randomUUID();
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,'web','Website','',?,'default',?,?)").run(project, timestamp, alice, alice);
});
afterEach(async () => {
  if (app) { try { app.close(); } catch { /* closed by the test */ } await Bun.sleep(0); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("who is notified", () => {
  test("a new issue notifies the people it mentions, never its author", async () => {
    const issue = await create(alice, `# Login fails\n\nHey ${mention(bob, "Bob")}, the form \`401\`s.\n\n\`\`\`\nsecret stack\n\`\`\``);
    const page = await inbox(bob);
    expect(page.unreadCount).toBe(1);
    expect(page.notifications).toHaveLength(1);
    const [item] = page.notifications as [UserNotification];
    expect(item.reason).toBe("mention");
    expect(item.title).toBe(`Alice mentioned you in !${issue.number}`);
    expect(item.action).toBe(`mentioned you in !${issue.number}`);
    expect(item.detail).toBe("Hey @Bob, the form 401s.");
    expect(item.actor).toEqual({ id: alice, name: "Alice" });
    expect(item.readAt).toBeNull();
    expect(item.issue).toMatchObject({ id: issue.id, number: issue.number, title: "Login fails", state: "open", workspaceSlug: workspace,
      workspaceName: "Test workspace", projectName: "Website", path: `/w/${workspace}/issues/${issue.number}`,
      url: `http://localhost:3000/w/${workspace}/issues/${issue.number}` });
    expect(item.events).toEqual([{ type: "created", mentioned: true }]);
    expect((await inbox(alice)).notifications).toEqual([]);
    expect((await inbox(carol)).unreadCount).toBe(0);
  });

  test("participants hear about comments and changes; others and the actor do not", async () => {
    const issue = await create(alice, `# Ship it\n\ncc ${mention(bob, "Bob")}`);
    await ok(bob, "/api/notifications/read", "POST", { all: true });
    // Carol joins through a comment mention; Bob is already a participant.
    await comment(alice, issue.id, `${mention(carol, "Carol")} can you review **this**?`);
    expect(await titles(bob)).toEqual([`Alice commented on !${issue.number}`, `Alice mentioned you in !${issue.number}`]);
    expect((await inbox(bob)).notifications[0]!.reason).toBe("participant");
    expect((await inbox(bob)).notifications[0]!.detail).toBe("@Carol can you review this?");
    expect(await titles(carol)).toEqual([`Alice mentioned you in !${issue.number}`]);
    expect(await titles(dave)).toEqual([]);
    // Carol answers: Alice is not a participant (only mentioned people are), Bob is.
    await comment(carol, issue.id, "Looks good");
    expect(await titles(alice)).toEqual([]);
    expect((await titles(bob))[0]).toBe(`Carol commented on !${issue.number}`);
    expect((await inbox(carol)).notifications.every((item) => item.actor?.id === alice)).toBe(true);
    // Mentioning yourself never notifies you.
    await comment(dave, issue.id, `${mention(dave, "Dave")} note to self`);
    expect(await titles(dave)).toEqual([]);
  });

  test("lifecycle, project and lane changes notify participants; card order does not", async () => {
    const other = randomUUID();
    app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,'api','API','',?,'default',?)").run(other, timestamp, alice);
    const first = await create(alice, `# First\n\n${mention(bob, "Bob")}`, { lane: "todo" });
    const second = await create(alice, "# Second", { lane: "todo" });
    const notifications = () => app.db.query("SELECT COUNT(*) AS count FROM notifications WHERE userId=?").get(bob) as { count: number };
    await ok(bob, "/api/notifications/read", "POST", { all: true }); age(bob);
    await ok(alice, "/api/projects/web/board/issues/reorder", "POST", { issueIds: [first.id], lane: "todo", beforeIssueId: null });
    await ok(alice, "/api/projects/web/board/issues/reorder", "POST", { issueIds: [second.id], lane: "todo", beforeIssueId: null });
    expect(notifications().count).toBe(1);
    await ok(alice, `/api/projects/web/board/issues/${first.id}`, "PATCH", { lane: "in_progress" });
    expect(await titles(bob)).toContain(`Alice moved !${first.number} to in-progress`);
    await ok(bob, "/api/notifications/read", "POST", { all: true }); age(bob);
    await ok(alice, `/api/issues/${first.id}/close`, "POST", { reason: "not_planned", comment: "Out of scope" });
    const closed = (await inbox(bob)).notifications[0]!;
    expect(closed.title).toBe(`Alice closed !${first.number} as not planned`);
    expect(closed.detail).toBe("Out of scope");
    expect(closed.events.map((event) => event.type)).toEqual(["commented", "closed"]);
    expect(closed.issue.state).toBe("closed");
    await ok(bob, "/api/notifications/read", "POST", { all: true }); age(bob);
    await ok(alice, `/api/issues/${first.id}`, "PATCH", { state: "open" });
    expect((await titles(bob))[0]).toBe(`Alice reopened !${first.number}`);
    await ok(bob, "/api/notifications/read", "POST", { all: true }); age(bob);
    await ok(alice, `/api/issues/${first.id}`, "PATCH", { projectId: other });
    const moved = (await inbox(bob)).notifications[0]!;
    expect(moved.title).toBe(`Alice moved !${first.number} to API`);
    expect(moved.events).toEqual([{ type: "project", project: "API" }]);
  });

  test("own deadline changes notify participants; inherited ones do not", async () => {
    const child = await create(alice, `# Child\n\n${mention(bob, "Bob")}`);
    const parent = await create(alice, `# Parent\n\nDepends on !${child.number}`);
    await ok(bob, "/api/notifications/read", "POST", { all: true }); age(bob);
    const latest = async (id: string) => (await ok(alice, `/api/issues/${id}`)).issue as { updatedAt: string; deadline: { inherited: boolean } | null };
    await ok(alice, `/api/issues/${parent.id}/deadline`, "PATCH", { deadlineAt: "2027-03-01T12:00:00.000Z", expectedUpdatedAt: (await latest(parent.id)).updatedAt });
    expect((await latest(child.id)).deadline?.inherited).toBe(true);
    expect((await inbox(bob)).unreadCount).toBe(0);
    await ok(alice, `/api/issues/${child.id}/deadline`, "PATCH", { deadlineAt: "2027-02-01T12:00:00.000Z", expectedUpdatedAt: (await latest(child.id)).updatedAt });
    const [item] = (await inbox(bob)).notifications;
    expect(item).toMatchObject({ title: `Alice changed the deadline of !${child.number}`, readAt: null,
      events: [{ type: "deadline", deadlineAt: "2027-02-01T12:00:00.000Z" }] });
  });

  test("lane actions notify participants like any other change", async () => {
    const issue = await create(alice, `# Automated\n\n${mention(bob, "Bob")}`, { lane: "todo" });
    await ok(alice, "/api/projects/web/board", "PATCH", { lanes: ["todo", "in_progress", "done"],
      laneTriggers: { in_progress: [{ type: "comment", body: "Work started" }] } });
    await ok(bob, "/api/notifications/read", "POST", { all: true }); age(bob);
    await ok(alice, "/api/projects/web/board/issues", "PUT", { issueIds: [issue.id], lane: "in_progress" });
    const [item] = (await inbox(bob)).notifications;
    expect(item!.readAt).toBeNull();
    expect(item!.events.map((event) => event.type)).toEqual(["commented", "lane"]);
    expect(item!.detail).toBe("Work started — Moved to in-progress");
  });

  test("drafts stay silent until published, which mentions everyone they mention", async () => {
    const draft = await create(alice, `# Plan\n\n${mention(bob, "Bob")}`, { state: "draft" });
    await comment(alice, draft.id, `Also ${mention(carol, "Carol")}`);
    expect((await inbox(bob)).notifications).toEqual([]);
    expect((await inbox(carol)).notifications).toEqual([]);
    const current = (await ok(alice, `/api/issues/${draft.id}`)).issue;
    await ok(alice, `/api/issues/${draft.id}/publish`, "POST", { expectedUpdatedAt: current.updatedAt });
    for (const userId of [bob, carol]) {
      const [item] = (await inbox(userId)).notifications;
      expect(item!.title).toBe(`Alice mentioned you in !${draft.number}`);
      expect(item!.reason).toBe("mention");
      expect(item!.events).toEqual([{ type: "published", mentioned: true }]);
    }
  });

  test("editing adds notifications only for newly mentioned people", async () => {
    const issue = await create(alice, `# Edit\n\n${mention(bob, "Bob")}`);
    const note = await comment(alice, issue.id, "First draft");
    await ok(bob, "/api/notifications/read", "POST", { all: true });
    await ok(alice, `/api/comments/${note.id}`, "PATCH", { body: "Second draft" });
    expect((await inbox(bob)).unreadCount).toBe(0);
    await ok(alice, `/api/comments/${note.id}`, "PATCH", { body: `Second draft, ${mention(carol, "Carol")}` });
    expect((await inbox(bob)).unreadCount).toBe(0);
    expect(await titles(carol)).toEqual([`Alice mentioned you in !${issue.number}`]);
    expect((await inbox(carol)).notifications[0]!.detail).toBe("Second draft, @Carol");
    // A body edit is an update for participants and a mention for newcomers.
    await ok(alice, `/api/issues/${issue.id}`, "PATCH", { body: `# Edit\n\n${mention(bob, "Bob")} ${mention(dave, "Dave")}` });
    expect((await inbox(bob)).notifications[0]).toMatchObject({ title: `Alice edited !${issue.number}`, reason: "participant", readAt: null });
    expect((await inbox(dave)).notifications[0]).toMatchObject({ title: `Alice mentioned you in !${issue.number}`, reason: "mention" });
    // Deleting a comment notifies nobody.
    await ok(carol, "/api/notifications/read", "POST", { all: true });
    await ok(alice, `/api/comments/${note.id}`, "DELETE");
    expect((await inbox(carol)).unreadCount).toBe(0);
  });
});

describe("grouping, reading and permissions", () => {
  test("unread activity by one person groups; reading or time starts a new notification", async () => {
    const issue = await create(alice, `# Group\n\n${mention(bob, "Bob")}`);
    await comment(alice, issue.id, "one");
    await comment(alice, issue.id, "two");
    let page = await inbox(bob);
    expect(page.notifications).toHaveLength(1);
    expect(page.notifications[0]!.title).toBe(`Alice mentioned you in !${issue.number}`);
    expect(page.notifications[0]!.detail).toBe("two");
    expect(page.notifications[0]!.events.map((event) => event.type)).toEqual(["created", "commented", "commented"]);
    // Another person's activity is separate.
    await comment(carol, issue.id, "three");
    page = await inbox(bob);
    expect(page.notifications.map((item) => item.title)).toEqual([`Carol commented on !${issue.number}`, `Alice mentioned you in !${issue.number}`]);
    expect(page.unreadCount).toBe(2);
    // Read notifications never gain activity.
    await ok(bob, "/api/notifications/read", "POST", { ids: [page.notifications[1]!.id] });
    await comment(alice, issue.id, "four");
    page = await inbox(bob);
    expect(page.notifications[0]!.title).toBe(`Alice commented on !${issue.number}`);
    expect(page.notifications).toHaveLength(3);
    // Neither do ones older than the window.
    age(bob);
    await comment(alice, issue.id, "five");
    await comment(alice, issue.id, "six");
    page = await inbox(bob);
    expect(page.notifications[0]!.title).toBe(`Alice left 2 comments on !${issue.number}`);
    expect(page.notifications).toHaveLength(4);
  });

  test("marking read, unread, by issue and all; unread filter and pagination", async () => {
    const issues = [];
    for (let index = 0; index < 5; index++) issues.push(await create(alice, `# Issue ${index}\n\n${mention(bob, "Bob")}`));
    let page = await inbox(bob, "?limit=2");
    expect(page.notifications.map((item) => item.issue.title)).toEqual(["Issue 4", "Issue 3"]);
    expect(page.nextBefore).not.toBeNull();
    page = await inbox(bob, `?limit=2&before=${page.nextBefore}`);
    expect(page.notifications.map((item) => item.issue.title)).toEqual(["Issue 2", "Issue 1"]);
    page = await inbox(bob, `?limit=2&before=${page.nextBefore}`);
    expect(page.notifications.map((item) => item.issue.title)).toEqual(["Issue 0"]);
    expect(page.nextBefore).toBeNull();
    const before = page.latestSequence;
    const marked = await ok(bob, "/api/notifications/read", "POST", { issueId: issues[0]!.id });
    expect(marked).toMatchObject({ updated: 1, unreadCount: 4 });
    expect(marked.latestSequence).toBeGreaterThan(before);
    expect((await ok(bob, "/api/notifications/read", "POST", { issueId: issues[0]!.id })).updated).toBe(0);
    const unread = await inbox(bob, "?filter=unread");
    expect(unread.notifications.map((item) => item.issue.title)).toEqual(["Issue 4", "Issue 3", "Issue 2", "Issue 1"]);
    const target = unread.notifications[0]!.id;
    await ok(bob, "/api/notifications/read", "POST", { ids: [target] });
    expect((await inbox(bob)).notifications[0]!.readAt).not.toBeNull();
    await ok(bob, "/api/notifications/read", "POST", { ids: [target], read: false });
    expect((await inbox(bob)).notifications[0]!.readAt).toBeNull();
    expect((await ok(bob, "/api/notifications/read", "POST", { all: true })).unreadCount).toBe(0);
    // Someone else's IDs are ignored.
    expect((await ok(carol, "/api/notifications/read", "POST", { ids: [target], read: false })).updated).toBe(0);
    expect((await inbox(bob)).unreadCount).toBe(0);
    for (const body of [{}, { ids: [] }, { all: false }, { issueId: "x" }, { ids: [target], issueId: issues[0]!.id }])
      expect((await request(bob, "/api/notifications/read", "POST", body)).status).toBe(400);
    expect((await request(bob, "/api/notifications?filter=read")).status).toBe(400);
    expect((await request(bob, "/api/notifications?before=nonsense")).status).toBe(400);
  });

  test("permissions are checked when notifying and on every read", async () => {
    // Dave has no access to the project, so his mention does not notify him.
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(dave, project);
    const issue = await create(alice, `# Private\n\n${mention(bob, "Bob")} ${mention(dave, "Dave")}`);
    expect((await inbox(dave)).notifications).toEqual([]);
    expect((await inbox(bob)).unreadCount).toBe(1);
    // Revoking Bob's access hides his notification and its count without deleting it.
    app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(bob, project);
    expect(await inbox(bob)).toMatchObject({ notifications: [], unreadCount: 0 });
    expect((await ok<NotificationUpdates>(bob, "/api/notifications/updates?after=0")).notifications).toEqual([]);
    app.db.query("DELETE FROM workspace_project_access WHERE userId=?").run(bob);
    expect((await titles(bob))).toEqual([`Alice mentioned you in !${issue.number}`]);
    // API keys: reading needs read scope, changing read state needs write scope.
    expect((await request(bob, "/api/notifications", "GET", undefined, readKeys.get(bob))).status).toBe(200);
    expect((await request(bob, "/api/notifications/read", "POST", { all: true }, readKeys.get(bob))).status).toBe(403);
    // Browser sessions need the exact origin to change read state.
    expect((await app.request("/api/notifications")).status).toBe(401);
  });

  test("notifications from every workspace share one inbox", async () => {
    app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('second','second','Second','hidden',?)").run(timestamp);
    for (const userId of [alice, bob]) app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'member','full')").run(userId);
    const response = await app.request("/api/issues", { method: "POST", headers: { Authorization: `Bearer ${keys.get(alice)}`, "X-Workspace-Slug": "second", "Content-Type": "application/json" },
      body: JSON.stringify({ body: `# Elsewhere\n\n${mention(bob, "Bob")}` }) });
    expect(response.status).toBe(200);
    await create(alice, `# Here\n\n${mention(bob, "Bob")}`);
    const page = await inbox(bob);
    expect(page.notifications.map((item) => [item.issue.title, item.issue.workspaceSlug, item.issue.path, item.issue.projectName])).toEqual([
      ["Here", workspace, `/w/${workspace}/issues/1`, "Website"],
      ["Elsewhere", "second", "/w/second/issues/1", null],
    ]);
    // Leaving a workspace hides its notifications.
    app.db.query("DELETE FROM workspace_members WHERE workspaceId='second' AND userId=?").run(bob);
    expect((await inbox(bob)).notifications.map((item) => item.issue.title)).toEqual(["Here"]);
  });

  test("each person keeps their newest notifications", async () => {
    const issue = await create(alice, `# Busy\n\n${mention(bob, "Bob")}`);
    const history = (app.db.query("SELECT id FROM issue_history WHERE issueId=? LIMIT 1").get(issue.id) as { id: number }).id;
    const insert = app.db.query("INSERT INTO notifications (userId,issueId,actorId,reason,createdAt,updatedAt,sequence) VALUES (?,?,?,'participant',?,?,?) RETURNING id");
    app.db.transaction(() => {
      for (let index = 0; index < NOTIFICATION_RETENTION; index++) {
        const time = new Date(Date.parse("2020-01-01T00:00:00.000Z") + index * 1000).toISOString();
        const { id } = insert.get(bob, issue.id, alice, time, time, -1 - index) as { id: number };
        app.db.query("INSERT INTO notification_events VALUES (?,?,0)").run(id, history);
      }
    })();
    await comment(carol, issue.id, "newest");
    const count = (app.db.query("SELECT COUNT(*) AS count FROM notifications WHERE userId=?").get(bob) as { count: number }).count;
    expect(count).toBe(NOTIFICATION_RETENTION);
    expect((await titles(bob))[0]).toBe(`Carol commented on !${issue.number}`);
    expect(app.db.query("SELECT 1 FROM notifications WHERE updatedAt='2020-01-01T00:00:00.000Z'").get()).toBeNull();
    expect(app.db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});

describe("updates for live clients", () => {
  test("updates return changes after a cursor and long-polls wake on new activity", async () => {
    const issue = await create(alice, `# Live\n\n${mention(bob, "Bob")}`);
    const summary = await ok<NotificationUpdates>(bob, "/api/notifications/updates");
    expect(summary).toMatchObject({ notifications: [], unreadCount: 1, hasMore: false });
    const cursor = summary.latestSequence;
    expect(cursor).toBeGreaterThan(0);
    expect((await ok<NotificationUpdates>(bob, `/api/notifications/updates?after=${cursor}`)).notifications).toEqual([]);
    const started = Date.now();
    const waiting = ok<NotificationUpdates>(bob, `/api/notifications/updates?after=${cursor}&wait=10`);
    await Bun.sleep(50);
    await comment(carol, issue.id, "Ping");
    const woken = await waiting;
    expect(Date.now() - started).toBeLessThan(5000);
    expect(woken.notifications.map((item) => item.title)).toEqual([`Carol commented on !${issue.number}`]);
    expect(woken.latestSequence).toBeGreaterThan(cursor);
    expect(woken.unreadCount).toBe(2);
    // Reading elsewhere is an update too, so clients can clear delivered alerts.
    const next = woken.latestSequence;
    const read = ok<NotificationUpdates>(bob, `/api/notifications/updates?after=${next}&wait=10`);
    await Bun.sleep(50);
    await ok(bob, "/api/notifications/read", "POST", { all: true });
    const changed = await read;
    expect(changed.unreadCount).toBe(0);
    expect(changed.notifications.every((item) => item.readAt !== null)).toBe(true);
    expect(changed.notifications).toHaveLength(2);
    // A quiet wait times out empty; a failed write never wakes it with phantom data.
    const quiet = Date.now();
    const empty = await ok<NotificationUpdates>(bob, `/api/notifications/updates?after=${changed.latestSequence}&wait=1`);
    expect(Date.now() - quiet).toBeGreaterThanOrEqual(900);
    expect(empty.notifications).toEqual([]);
    expect((await request(bob, "/api/notifications/updates?after=1&wait=26")).status).toBe(400);
    expect((await request(bob, "/api/notifications/updates?after=-1")).status).toBe(400);
  });

  test("shutting down answers waiting long-polls instead of hanging", async () => {
    await create(alice, `# Bye\n\n${mention(bob, "Bob")}`);
    const { latestSequence } = await ok<NotificationUpdates>(bob, "/api/notifications/updates");
    const started = Date.now();
    const waiting = request(bob, `/api/notifications/updates?after=${latestSequence}&wait=20`);
    await Bun.sleep(50);
    app.close();
    const result = await waiting;
    expect(result.status).toBe(503);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

test("migration 37 adds empty notification storage to an existing database and is idempotent", () => {
  const path = join(directory, "schema36.sqlite");
  let db = openDatabase(path, 36);
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('old','Old','old@test.invalid','member',?)").run(timestamp);
  db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId) VALUES (1,'Issue','# Issue','todo','normal','[]','old',?,?,'default')").run(timestamp, timestamp);
  db.query("INSERT INTO issue_history(issueId,actorId,createdAt,action,changes) VALUES (1,'old',?,'commented','[]')").run(timestamp);
  const before = db.query("SELECT * FROM issues").all();
  // Stop at 37: later migrations add issue columns of their own.
  db.close(); db = openDatabase(path, 37);
  expect(db.query("SELECT * FROM issues").all()).toEqual(before);
  expect(db.query("SELECT COUNT(*) AS count FROM notifications").get()).toEqual({ count: 0 });
  expect(db.query("SELECT value FROM notification_sequence").get()).toEqual({ value: 0 });
  expect(db.query("SELECT version FROM migrations WHERE version=37").get()).toEqual({ version: 37 });
  db.close(); db = openDatabase(path);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  db.close();
});
