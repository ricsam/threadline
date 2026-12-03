import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import type { Project } from "../shared/types";
import type { NotificationPage, ProjectNotification } from "../shared/notifications";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
let directory: string;
let app: ReturnType<typeof createApp>;
const timestamp = "2026-01-01T00:00:00.000Z";
const workspace = "test-workspace";
const baseUrl = "http://localhost:3000";
type Account = { id: string; cookie: string; key: string };
let admin: Account, alice: Account, bob: Account, carol: Account, dave: Account;
let project: Project;

function account(name: string, role: "admin" | "member" = "member", defaultAccess = "read", systemRole = "member"): Account {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(id, name, `${name.toLowerCase()}@example.test`, systemRole, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,?)").run(id, role, defaultAccess);
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), id, Date.now() + 600000);
  const key = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), id, createHash("sha256").update(key).digest("hex"), "Local test", key.slice(0, 12), JSON.stringify(["read", "write"]), timestamp, "2099-01-01T00:00:00.000Z");
  return { id, cookie: `session=${token}`, key };
}
/** As the browser does: a session cookie, the exact origin and the workspace header. */
async function call<T = any>(as: Account, path: string, method = "GET", body?: unknown, viaKey = false) {
  const headers: Record<string, string> = { "X-Workspace-Slug": workspace, ...(viaKey ? { Authorization: `Bearer ${as.key}` } : { Cookie: as.cookie, Origin: baseUrl }) };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await app.request(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() as T };
}
async function ok<T = any>(as: Account, path: string, method = "GET", body?: unknown) {
  const result = await call<T>(as, path, method, body);
  if (result.status !== 200) throw new Error(`${method} ${path} → ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}
const view = async (as: Account, slug = project.slug) => (await ok<{ project: Project }>(as, `/api/projects/${slug}`)).project;
const inbox = (as: Account, query = "?include=projects") => ok<NotificationPage>(as, `/api/notifications${query}`);
const projectItems = async (as: Account) => (await inbox(as)).notifications.filter((item): item is ProjectNotification => !item.issue);
const ask = (as: Account, message = "", slug = project.slug) => call<{ request: { id: string }; project: Project }>(as, `/api/projects/${slug}/access-requests`, "POST", { message });
const setNone = (userId: string, projectId = project.id) =>
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(userId, projectId);
const lanes = (as: Account) => call(as, `/api/projects/${project.slug}/board/lanes/todo`, "PATCH", { label: `todo-${randomBytes(3).toString("hex")}` });

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "threadline-project-roles-test-"));
  app = createApp({ dataDir: directory, baseUrl, production: false, encryptionKey: Buffer.alloc(32, 41).toString("base64"),
    migrationWorkspaceSlug: workspace, migrationWorkspaceName: "Test workspace", pluginDefinitions: [] });
  admin = account("Admin", "admin", "full");
  alice = account("Alice", "member", "full");
  bob = account("Bob");
  carol = account("Carol");
  dave = account("Dave");
  project = (await ok<{ project: Project }>(alice, "/api/projects", "POST", { name: "Website", slug: "web" })).project;
});
afterEach(async () => {
  if (app) { try { app.close(); } catch { /* closed by the test */ } await Bun.sleep(0); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("owners and editors", () => {
  test("the creator owns a new project and manages its board; others with Full access don't", async () => {
    expect(project).toMatchObject({ ownerId: alice.id, owner: { id: alice.id, name: "Alice" }, editors: [], projectRole: "owner",
      canManageLanes: true, canManageEditors: true, canRequestEdit: false, editRequest: null, pendingEditRequests: 0 });
    expect((await lanes(alice)).status).toBe(200);
    // Workspace administrators have Full access and decide requests, but don't manage boards unasked.
    const asAdmin = await view(admin);
    expect(asAdmin).toMatchObject({ access: "full", projectRole: null, canManageLanes: false, canManageEditors: true, canRequestEdit: false });
    expect((await lanes(admin)).status).toBe(403);
    expect(await view(bob)).toMatchObject({ access: "read", owner: { name: "Alice" }, canManageEditors: false, canRequestEdit: true });
  });

  test("editors get Full access whatever their override says, and manage the board", async () => {
    expect((await call(bob, `/api/projects/web`, "PATCH", { name: "Renamed" })).status).toBe(403);
    await ok(alice, `/api/projects/web/editors/${bob.id}`, "PUT");
    setNone(bob.id);
    expect(await view(bob)).toMatchObject({ access: "full", projectRole: "editor", canManageLanes: true, canRequestEdit: false });
    expect((await lanes(bob)).status).toBe(200);
    await ok(bob, `/api/projects/web`, "PATCH", { name: "Renamed" });
    expect((await ok(alice, "/api/projects")).projects.find((item: Project) => item.id === project.id).editors).toEqual([{ id: bob.id, name: "Bob" }]);
    // Editors step down themselves; then the override applies again.
    expect((await ok(bob, `/api/projects/web/editors/${bob.id}`, "DELETE")).project).toBeNull();
    expect((await call(bob, `/api/projects/web`)).status).toBe(404);
  });

  test("an owner who doesn't manage the workspace can't undo an administrator's None", async () => {
    setNone(carol.id);
    expect((await call(alice, `/api/projects/web/editors/${carol.id}`, "PUT")).status).toBe(403);
    expect((await call(alice, "/api/projects/web/owner", "PUT", { userId: carol.id })).status).toBe(403);
    // A workspace administrator can.
    await ok(admin, `/api/projects/web/editors/${carol.id}`, "PUT");
    expect(await view(carol)).toMatchObject({ access: "full", projectRole: "editor" });
    // Only members of the workspace can have roles; only managers and the owner change them.
    expect((await call(alice, `/api/projects/web/editors/${randomUUID()}`, "PUT")).status).toBe(400);
    expect((await call(bob, `/api/projects/web/editors/${dave.id}`, "PUT")).status).toBe(403);
    expect((await call(bob, `/api/projects/web/editors/${carol.id}`, "DELETE")).status).toBe(403);
  });

  test("ownership moves to another member, optionally keeping the previous owner as an editor", async () => {
    await ok(alice, "/api/projects/web/owner", "PUT", { userId: bob.id, keepPreviousOwnerAsEditor: true });
    expect(await view(bob)).toMatchObject({ ownerId: bob.id, projectRole: "owner", access: "full", canManageEditors: true, revision: 2 });
    expect(await view(alice)).toMatchObject({ projectRole: "editor", canManageLanes: true, canManageEditors: false });
    expect((await projectItems(bob)).map((item) => item.title)).toEqual(["Alice made you the owner of Website"]);
    // Owners hand ownership on; only workspace managers leave a project without one.
    expect((await call(bob, "/api/projects/web/owner", "PUT", { userId: null })).status).toBe(403);
    await ok(bob, "/api/projects/web/owner", "PUT", { userId: carol.id });
    expect(await view(bob)).toMatchObject({ access: "read", projectRole: null, canManageLanes: false });
    await ok(admin, "/api/projects/web/owner", "PUT", { userId: null });
    expect(await view(carol)).toMatchObject({ ownerId: null, owner: null, projectRole: null });
    expect((await call(admin, "/api/projects/web/owner", "PUT", { userId: randomUUID() })).status).toBe(400);
  });

  test("leaving the workspace ends roles and pending requests there", async () => {
    await ok(alice, `/api/projects/web/editors/${bob.id}`, "PUT");
    expect((await ask(carol)).status).toBe(200);
    for (const person of [alice, bob, carol]) app.db.query("DELETE FROM workspace_members WHERE workspaceId='default' AND userId=?").run(person.id);
    const row = app.db.query("SELECT ownerId FROM projects WHERE id=?").get(project.id);
    expect(row).toEqual({ ownerId: null });
    expect(app.db.query("SELECT COUNT(*) AS count FROM project_editors").get()).toEqual({ count: 0 });
    expect(app.db.query("SELECT COUNT(*) AS count FROM project_access_requests").get()).toEqual({ count: 0 });
    // Rejoining restores nothing.
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','read')").run(bob.id);
    expect(await view(bob)).toMatchObject({ projectRole: null, access: "read" });
    expect(() => app.db.query("UPDATE projects SET ownerId=? WHERE id=?").run(alice.id, project.id)).toThrow("Project owner must be a workspace member");
    expect(() => app.db.query("INSERT INTO project_editors VALUES (?,?,NULL,?)").run(project.id, alice.id, timestamp)).toThrow("Project editors must be workspace members");
  });
});

describe("requests for edit access", () => {
  test("a request notifies the owner, who approves it in the inbox, and the requester hears back", async () => {
    const asked = await ask(bob, "  I'd like to fix the docs  ");
    expect(asked.status).toBe(200);
    expect(asked.data.project.editRequest).toMatchObject({ id: asked.data.request.id });
    expect(asked.data.request).toMatchObject({ status: "pending", message: "I'd like to fix the docs", user: { id: bob.id, name: "Bob" } });
    expect((await ask(bob)).status).toBe(409);
    expect((await view(alice)).pendingEditRequests).toBe(1);
    const [notification] = await projectItems(alice);
    expect(notification).toMatchObject({ kind: "access_requested", issue: null, reason: "project", readAt: null,
      title: "Bob requested edit access to Website", detail: "“I'd like to fix the docs”",
      project: { id: project.id, slug: "web", name: "Website", workspaceSlug: workspace, path: `/w/${workspace}/projects/web`, url: `${baseUrl}/w/${workspace}/projects/web` },
      request: { status: "pending", canDecide: true, user: { id: bob.id, name: "Bob" } } });
    // Only the people who decide see the list of requests.
    expect((await ok(alice, "/api/projects/web/access-requests")).requests.map((item: { user: { name: string } }) => item.user.name)).toEqual(["Bob"]);
    expect((await call(bob, "/api/projects/web/access-requests")).status).toBe(403);
    expect((await call(bob, `/api/projects/web/access-requests/${asked.data.request.id}/approve`, "POST")).status).toBe(403);

    const approved = await ok(alice, `/api/projects/web/access-requests/${asked.data.request.id}/approve`, "POST");
    expect(approved.request).toMatchObject({ status: "approved", decidedBy: { id: alice.id, name: "Alice" } });
    expect(await view(bob)).toMatchObject({ access: "full", projectRole: "editor", canManageLanes: true, editRequest: null });
    expect((await projectItems(bob)).map((item) => [item.kind, item.title])).toEqual([["access_approved", "Alice approved your request for edit access to Website"]]);
    const settled = (await projectItems(alice))[0]!;
    expect(settled.readAt).not.toBeNull();
    expect(settled).toMatchObject({ detail: "“I'd like to fix the docs” — Approved by Alice", request: { status: "approved", canDecide: false } });
    expect((await call(alice, `/api/projects/web/access-requests/${asked.data.request.id}/decline`, "POST")).status).toBe(409);
  });

  test("declined and withdrawn requests; who may ask", async () => {
    const first = (await ask(bob)).data.request;
    await ok(alice, `/api/projects/web/access-requests/${first.id}/decline`, "POST");
    expect(await view(bob)).toMatchObject({ access: "read", projectRole: null, editRequest: null, canRequestEdit: true });
    expect((await projectItems(bob)).map((item) => item.title)).toEqual(["Alice declined your request for edit access to Website"]);
    // Asking again is allowed; withdrawing settles the owner's notification.
    const second = (await ask(bob)).data.request;
    expect((await call(carol, `/api/projects/web/access-requests/${second.id}`, "DELETE")).status).toBe(404);
    await ok(bob, `/api/projects/web/access-requests/${second.id}`, "DELETE");
    const items = await projectItems(alice);
    expect(items[0]).toMatchObject({ detail: "Withdrawn", request: { status: "withdrawn", canDecide: false } });
    expect(items[0]!.readAt).not.toBeNull();
    expect((await call(alice, `/api/projects/web/access-requests/${second.id}/approve`, "POST")).status).toBe(409);
    // Owners, editors and managers don't ask; nobody asks for an archived project.
    expect((await ask(alice)).status).toBe(409);
    expect((await ask(admin)).status).toBe(409);
    await ok(alice, "/api/projects/web", "PATCH", { archived: true });
    expect((await ask(carol)).status).toBe(409);
    expect((await view(carol)).canRequestEdit).toBe(false);
    setNone(dave.id);
    expect((await ask(dave)).status).toBe(404);
  });

  test("without an owner, the workspace's owners and administrators decide", async () => {
    await ok(admin, "/api/projects/web/owner", "PUT", { userId: null });
    const second = account("Second admin", "admin", "full");
    app.db.query("UPDATE workspaces SET ownerId=? WHERE id='default'").run(dave.id);
    const request = (await ask(bob)).data.request;
    for (const person of [admin, second, dave]) expect((await projectItems(person)).map((item) => item.title)).toEqual(["Bob requested edit access to Website"]);
    expect(await projectItems(alice)).toEqual([]);
    await ok(dave, `/api/projects/web/access-requests/${request.id}/approve`, "POST");
    // Everyone's request notification shows the outcome and is read.
    for (const person of [admin, second, dave]) expect((await projectItems(person))[0]).toMatchObject({ detail: "Approved by Dave", request: { canDecide: false } });
    expect((await inbox(admin)).unreadCount).toBe(0);
  });

  test("a direct role answers a pending request", async () => {
    const request = (await ask(bob)).data.request;
    await ok(alice, `/api/projects/web/editors/${bob.id}`, "PUT");
    expect((await ok(alice, "/api/projects/web/access-requests")).requests).toEqual([]);
    expect(app.db.query("SELECT status,decidedById FROM project_access_requests WHERE id=?").get(Number(request.id))).toEqual({ status: "approved", decidedById: alice.id });
    expect((await projectItems(bob)).map((item) => item.kind)).toEqual(["access_approved"]);
    await ok(alice, `/api/projects/web/editors/${carol.id}`, "PUT");
    expect((await projectItems(carol)).map((item) => item.title)).toEqual(["Alice made you an editor of Website"]);
  });

  test("API keys ask and read, but can't grant or take roles", async () => {
    const asked = await call<{ request: { id: string } }>(bob, "/api/projects/web/access-requests", "POST", { message: "" }, true);
    expect(asked.status).toBe(200);
    const id = asked.data.request.id;
    for (const [path, method] of [[`/api/projects/web/access-requests/${id}/approve`, "POST"], [`/api/projects/web/access-requests/${id}/decline`, "POST"],
      [`/api/projects/web/editors/${carol.id}`, "PUT"], [`/api/projects/web/editors/${carol.id}`, "DELETE"], ["/api/projects/web/owner", "PUT"]] as const)
      expect((await call(alice, path, method, method === "PUT" && path.endsWith("owner") ? { userId: carol.id } : undefined, true)).status).toBe(403);
    expect((await call(alice, "/api/projects/web/access-requests", "GET", undefined, true)).status).toBe(200);
    expect((await call(bob, `/api/projects/web/access-requests/${id}`, "DELETE", undefined, true)).status).toBe(200);
  });

  test("older clients never see project notifications, in lists, updates, counts or mark-all", async () => {
    await ask(bob);
    expect(await inbox(alice, "")).toMatchObject({ notifications: [], unreadCount: 0 });
    const updates = await ok(alice, "/api/notifications/updates?after=0");
    expect(updates).toMatchObject({ notifications: [], unreadCount: 0 });
    expect(updates.latestSequence).toBeGreaterThan(0);
    expect((await ok(alice, "/api/notifications/read", "POST", { all: true })).updated).toBe(0);
    expect((await inbox(alice)).unreadCount).toBe(1);
    const newer = await ok(alice, "/api/notifications/updates?after=0&include=projects");
    expect(newer.notifications.map((item: ProjectNotification) => item.kind)).toEqual(["access_requested"]);
    expect((await ok(alice, "/api/notifications/read?include=projects", "POST", { all: true })).updated).toBe(1);
    expect((await call(alice, "/api/notifications?include=issues")).status).toBe(400);
  });

  test("a requester who can no longer see the project no longer sees its notifications", async () => {
    const request = (await ask(bob)).data.request;
    await ok(alice, `/api/projects/web/access-requests/${request.id}/decline`, "POST");
    expect(await projectItems(bob)).toHaveLength(1);
    setNone(bob.id);
    expect(await projectItems(bob)).toEqual([]);
  });
});

test("migration 40 makes creators with Full access owners, keeps notifications and is idempotent", () => {
  const path = join(directory, "schema39.sqlite");
  let db = openDatabase(path, 39);
  const insertUser = db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)");
  for (const [id, role] of [["full", "member"], ["reader", "member"], ["denied", "member"], ["gone", "member"], ["root", "admin"], ["boss", "member"]] as const)
    insertUser.run(id, id, `${id}@test.invalid`, role, timestamp);
  const member = db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,?)");
  member.run("full", "member", "full"); member.run("reader", "member", "read"); member.run("denied", "member", "full"); member.run("boss", "member", "read");
  // New instance administrators join the Default workspace by themselves.
  db.query("UPDATE workspace_members SET role='member',defaultAccess='none' WHERE userId='root'").run();
  db.query("UPDATE workspaces SET ownerId='boss' WHERE id='default'").run();
  const insertProject = db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,?,?,'',?,'default',?)");
  for (const [id, creator] of [["p-full", "full"], ["p-reader", "reader"], ["p-denied", "denied"], ["p-gone", "gone"], ["p-root", "root"], ["p-boss", "boss"], ["p-none", null]] as const)
    insertProject.run(id, id, id, timestamp, creator);
  db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default','denied','p-denied','read')").run();
  db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId) VALUES (1,'Issue','# Issue','todo','normal','[]','full',?,?,'default')").run(timestamp, timestamp);
  db.query("INSERT INTO issue_history(issueId,actorId,createdAt,action,changes) VALUES (1,'full',?,'commented','[]')").run(timestamp);
  const notify = db.query("INSERT INTO notifications(userId,issueId,actorId,reason,createdAt,updatedAt,sequence,readAt) VALUES (?,1,'full','participant',?,?,?,?)");
  notify.run("reader", timestamp, timestamp, 1, null); notify.run("reader", timestamp, timestamp, 2, timestamp); notify.run("boss", timestamp, timestamp, 3, null);
  db.query("INSERT INTO notification_events(notificationId,historyId,mention) VALUES (1,1,0),(2,1,0),(3,1,1)").run();
  // The newest notification was deleted: its ID must never come back.
  db.query("DELETE FROM notifications WHERE id=3").run();
  const before = db.query("SELECT * FROM notifications ORDER BY id").all() as Record<string, unknown>[];
  const events = db.query("SELECT * FROM notification_events ORDER BY notificationId").all();
  const projects = db.query("SELECT * FROM projects ORDER BY id").all() as Record<string, unknown>[];
  db.close(); db = openDatabase(path);
  const owners = Object.fromEntries((db.query("SELECT id,ownerId FROM projects").all() as { id: string; ownerId: string | null }[]).map((row) => [row.id, row.ownerId]));
  expect(owners).toEqual({ "p-full": "full", "p-reader": null, "p-denied": null, "p-gone": null, "p-root": "root", "p-boss": "boss", "p-none": null });
  expect(db.query("SELECT * FROM projects ORDER BY id").all()).toEqual(projects.map((row) => ({ ...row, ownerId: owners[row.id as string] })));
  expect(db.query("SELECT * FROM notifications ORDER BY id").all()).toEqual(before.map((row) => ({ ...row, kind: "issue", projectId: null, requestId: null })));
  expect(db.query("SELECT * FROM notification_events ORDER BY notificationId").all()).toEqual(events);
  db.query("INSERT INTO notifications(userId,issueId,actorId,reason,createdAt,updatedAt,sequence) VALUES ('reader',1,'full','mention',?,?,4)").run(timestamp, timestamp);
  expect((db.query("SELECT MAX(id) AS id FROM notifications").get() as { id: number }).id).toBe(4);
  expect(db.query("SELECT name FROM sqlite_schema WHERE type='index' AND tbl_name='notifications' ORDER BY name").all().map((row: any) => row.name))
    .toEqual(["notifications_request", "notifications_sequence", "notifications_user_activity", "notifications_user_issue", "notifications_user_sequence"]);
  expect(() => db.query("INSERT INTO notifications(userId,kind,issueId,actorId,reason,createdAt,updatedAt,sequence) VALUES ('reader','access_requested',1,'full','project',?,?,5)").run(timestamp, timestamp)).toThrow();
  expect(db.query("SELECT COUNT(*) AS count FROM migrations WHERE version=40").get()).toEqual({ count: 1 });
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT COUNT(*) AS count FROM migrations WHERE version=40").get()).toEqual({ count: 1 });
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  db.close();
});
