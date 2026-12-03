import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { defaultSavedBoardConfig } from "./saved-boards";
import { registerViews } from "./views";
import type { AppEnv } from "./api-access";
import { boardAutomation, type BoardAutomation } from "./board-automation";
import { dependencyService, registerDependencyCanvas } from "./issue-dependencies";
import { deadlineService } from "./issue-deadlines";
import type { User } from "../shared/types";

let directory: string, app: ReturnType<typeof createApp>, owner: string, key: string;
const timestamp = "2026-01-01T00:00:00.000Z";
function token(userId: string, scopes = '["read","write"]') {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Test", value.slice(0, 12), scopes, timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
function member(options: { role?: "admin" | "member"; systemRole?: "admin" | "member"; scope?: "all" | "selected"; permission?: "read" | "write"; ids?: string[]; issueAccess?: string } = {}) {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Member',?,?,?)").run(id, `${id}@test.invalid`, options.systemRole ?? "member", timestamp);
  app.db.query(`INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewScope,viewPermission,viewIds) VALUES ('default',?,?,?,?,?,?)
    ON CONFLICT(workspaceId,userId) DO UPDATE SET role=excluded.role,defaultAccess=excluded.defaultAccess,viewScope=excluded.viewScope,viewPermission=excluded.viewPermission,viewIds=excluded.viewIds`)
    .run(id, options.role ?? "member", options.issueAccess ?? "read", options.scope ?? "selected", options.permission ?? "read", JSON.stringify(options.ids ?? []));
  return { id, key: token(id) };
}
async function request(path: string, method = "GET", body?: unknown, bearer = key, workspace = "test") {
  const response = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": workspace }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function view(kind = "board", visibility = "workspace", bearer = key) {
  const result = await request("views", "POST", { name: `${kind} view`, kind, visibility }, bearer);
  expect(result.status).toBe(201); return result.data.view;
}
async function issue(body: string, extra = {}) {
  const result = await request("issues", "POST", { body, ...extra });
  expect(result.status).toBe(200); return result.data.issue;
}
const emptyCanvas = { rootIds: [], hiddenIds: [], positions: {}, sides: {}, revision: 0 };
beforeEach(() => {
  // The exact per-test directory is owned by this run and only it is removed.
  directory = mkdtempSync(join(tmpdir(), "threadline-views-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 19).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  const creator = member({ role: "admin", issueAccess: "full" }); owner = creator.id; key = creator.key;
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("migration preserves board configuration, placements, provenance, canvas state and historical grants exactly once", () => {
  const path = join(directory, "old.sqlite");
  let db = openDatabase(path, 33);
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('old','Old','old@test.invalid','member',?)").run(timestamp);
  db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default','old','member','read')").run();
  db.query("INSERT INTO workspace_invitations VALUES ('invite','default','invited@test.invalid','none','[]',?)").run(timestamp);
  const config = { ...defaultSavedBoardConfig(), search: "preserve", laneTriggers: { done: [{ type: "close" }] } };
  db.query("INSERT INTO personal_boards VALUES ('personal','old','default','Private',?,7,?,?)").run(JSON.stringify(config), timestamp, timestamp);
  db.query("INSERT INTO workspace_boards VALUES ('shared','default','Shared',?,9,?,?)").run(JSON.stringify(config), timestamp, timestamp);
  db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId) VALUES (1,'Issue','# Issue','todo','normal','[]','old',?,?,'default')").run(timestamp, timestamp);
  db.exec("INSERT INTO personal_board_cards VALUES ('personal',1,'todo',4); INSERT INTO workspace_board_cards VALUES ('shared',1,'done',8); INSERT INTO workspace_board_synced_cards VALUES ('shared',1,'todo',2);");
  db.query("INSERT INTO dependency_canvases(workspaceId,userId,rootIds,hiddenIds,positions,revision) VALUES ('default','old','[\"1\"]','[]',?,4)").run('{"1":{"x":25,"y":50}}');
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT id,name,visibility,ownerId,revision,createdAt,updatedAt,config FROM views WHERE kind='board' ORDER BY id").all()).toEqual([
    { id: "personal", name: "Private", visibility: "private", ownerId: "old", revision: 7, createdAt: timestamp, updatedAt: timestamp, config: JSON.stringify(config) },
    { id: "shared", name: "Shared", visibility: "workspace", ownerId: null, revision: 9, createdAt: timestamp, updatedAt: timestamp, config: JSON.stringify(config) },
  ]);
  expect(db.query("SELECT * FROM view_board_cards ORDER BY boardId").all()).toEqual([{ boardId: "personal", issueId: 1, lane: "todo", position: 4 }, { boardId: "shared", issueId: 1, lane: "done", position: 8 }]);
  expect(db.query("SELECT * FROM view_board_synced_cards").all()).toEqual([{ boardId: "shared", issueId: 1, lane: "todo", position: 2 }]);
  const canvas = db.query("SELECT * FROM views WHERE kind='canvas'").get() as any;
  expect(canvas).toMatchObject({ ownerId: "old", visibility: "private", name: "Dependency canvas", revision: 4 });
  expect(JSON.parse(canvas.config)).toEqual({ rootIds: ["1"], hiddenIds: [], positions: { "1": { x: 25, y: 50 } } });
  for (const table of ["workspace_members", "workspace_invitations"])
    expect(db.query(`SELECT viewScope,viewPermission,viewIds FROM ${table}`).get()).toEqual({ viewScope: "all", viewPermission: "write", viewIds: "[]" });
  expect(db.query("SELECT type FROM sqlite_schema WHERE name='personal_boards'").get()).toEqual({ type: "view" });
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT count(*) AS n FROM views").get()).toEqual({ n: 3 });
  expect(db.query("SELECT id FROM views WHERE kind='canvas'").get()).toEqual({ id: canvas.id });
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('new','New','new@test.invalid','member',?)").run(timestamp);
  db.exec("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default','new','member','full')");
  expect(db.query("SELECT viewScope,viewPermission,viewIds FROM workspace_members WHERE userId='new'").get()).toEqual({ viewScope: "selected", viewPermission: "read", viewIds: "[]" });
  db.close();
});

test("private views are owner-only even to admins; shared grants never grant project issue access", async () => {
  const personal = await view("board", "private"), shared = await view();
  const admin = member({ systemRole: "admin" }), reader = member({ scope: "all", issueAccess: "none" });
  for (const target of [admin, reader]) {
    expect((await request(`views/${personal.id}`, "GET", undefined, target.key)).status).toBe(404);
    expect((await request(`me/boards/${personal.id}`, "GET", undefined, target.key)).status).toBe(404);
    expect((await request(`workspace-boards/${personal.id}`, "GET", undefined, target.key)).status).toBe(404);
    expect((await request("views", "GET", undefined, target.key)).data.views.map((v: any) => v.id)).toEqual([shared.id]);
  }
  const secret = await issue("# Secret issue");
  await request(`views/${shared.id}/board`, "PATCH", { revision: 1, cards: [{ issueId: secret.id, lane: "todo" }] });
  expect((await request(`views/${shared.id}/board`, "GET", undefined, reader.key)).data.board.cards).toEqual([]);
  expect((await request(`issues/${secret.id}`, "GET", undefined, reader.key)).status).toBe(404);
  app.db.exec("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','public','2026')");
  expect((await request(`views/${shared.id}`, "GET", undefined, key, "foreign")).status).toBe(404);
  app.db.query("DELETE FROM workspace_members WHERE userId=?").run(admin.id);
  expect((await request(`views/${shared.id}`, "GET", undefined, admin.key)).status).toBe(404);
});

test("selected read/write grants, metadata management, API key scopes and legacy endpoints all enforce permissions", async () => {
  const shared = await view(), other = await view(), canvas = await view("canvas");
  const reader = member({ ids: [shared.id, canvas.id] }), writer = member({ ids: [shared.id], permission: "write" });
  expect((await request("views", "GET", undefined, reader.key)).data.views.map((v: any) => v.id).sort()).toEqual([shared.id, canvas.id].sort());
  expect((await request(`views/${other.id}`, "GET", undefined, reader.key)).status).toBe(404);
  for (const path of [`views/${shared.id}/board`, `workspace-boards/${shared.id}`]) {
    expect((await request(path, "PATCH", { revision: 1, search: "denied" }, reader.key)).status).toBe(403);
    expect((await request(path, "PATCH", { revision: 1, name: "denied" }, writer.key)).status).toBe(403);
  }
  expect((await request(`views/${canvas.id}/canvas`, "PUT", emptyCanvas, reader.key)).status).toBe(403);
  expect((await request(`views/${canvas.id}/canvas/preview`, "POST", emptyCanvas, reader.key)).status).toBe(200);
  expect((await request(`views/${shared.id}`, "PATCH", { revision: 1, name: "Denied" }, writer.key)).status).toBe(403);
  expect((await request(`views/${shared.id}`, "DELETE", { revision: 1 }, writer.key)).status).toBe(403);
  expect((await request(`workspace-boards/${shared.id}`, "DELETE", undefined, writer.key)).status).toBe(403);
  const changed = await request(`views/${shared.id}/board`, "PATCH", { revision: 1, name: shared.name, search: "changed" }, writer.key);
  expect(changed.status).toBe(200); expect(changed.data.board.revision).toBe(2);
  expect((await request(`views/${shared.id}`)).data.view.revision).toBe(2);
  expect((await request(`workspace-boards/${shared.id}`)).data.board.search).toBe("changed");
  const readKey = token(owner, '["read"]');
  expect((await request(`views/${shared.id}/board`, "GET", undefined, readKey)).status).toBe(200);
  expect((await request(`views/${shared.id}/board`, "PATCH", { revision: 2 }, readKey)).status).toBe(403);
});

test("creation and sharing require all/write; membership revoke/re-add cannot restore old selected grants", async () => {
  const limited = member(), allWriter = member({ scope: "all", permission: "write" });
  expect((await request("views", "GET", undefined, limited.key)).data.canCreateShared).toBe(false);
  for (const endpoint of ["views", "workspace-boards"]) expect((await request(endpoint, "POST", { name: "Denied", ...(endpoint === "views" ? { kind: "board", visibility: "workspace" } : {}) }, limited.key)).status).toBe(403);
  const personal = await view("canvas", "private", limited.key);
  expect((await request(`views/${personal.id}`, "PATCH", { revision: 0, visibility: "workspace" }, limited.key)).status).toBe(403);
  const shared = await view("board", "workspace", allWriter.key);
  // Owner still manages their own shared view after their broad grant is revoked.
  app.db.query("UPDATE workspace_members SET viewScope='selected',viewPermission='read' WHERE userId=?").run(allWriter.id);
  expect((await request(`views/${shared.id}`, "GET", undefined, allWriter.key)).data.view).toMatchObject({ access: "write", canManage: true });
  app.db.query("UPDATE workspace_members SET viewIds=? WHERE userId=?").run(JSON.stringify([shared.id]), limited.id);
  app.db.query("DELETE FROM workspace_members WHERE userId=?").run(limited.id);
  expect((await request(`views/${personal.id}`, "GET", undefined, limited.key)).status).toBe(404);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','read')").run(limited.id);
  expect((await request(`views/${shared.id}`, "GET", undefined, limited.key)).status).toBe(404);
  expect((await request(`views/${personal.id}`, "GET", undefined, limited.key)).status).toBe(200);
});

test("metadata revisions protect deletion and sharing; privatizing clears selected member and pending invitation grants", async () => {
  const shared = await view(), reader = member({ ids: [shared.id] });
  app.db.query("INSERT INTO workspace_invitations(id,workspaceId,email,defaultAccess,projectAccess,createdAt,viewIds) VALUES (?,'default','pending@test.invalid','none','[]',?,?)")
    .run(randomUUID(), timestamp, JSON.stringify([shared.id]));
  expect((await request(`views/${shared.id}`, "PATCH", { revision: 0, name: "stale" })).status).toBe(409);
  expect((await request(`views/${shared.id}`, "DELETE", { revision: 0 })).status).toBe(409);
  const privateView = await request(`views/${shared.id}`, "PATCH", { revision: 1, visibility: "private", name: "Personal now" });
  expect(privateView.data.view).toMatchObject({ revision: 2, ownerId: owner, visibility: "private", name: "Personal now" });
  expect((await request(`workspace-boards/${shared.id}`)).status).toBe(404);
  expect((await request(`me/boards/${shared.id}`)).data.board.name).toBe("Personal now");
  expect(app.db.query("SELECT viewIds FROM workspace_members WHERE userId=?").get(reader.id)).toEqual({ viewIds: "[]" });
  expect(app.db.query("SELECT viewIds FROM workspace_invitations WHERE email='pending@test.invalid'").get()).toEqual({ viewIds: "[]" });
  expect((await request(`views/${shared.id}`, "PATCH", { revision: 2, visibility: "workspace" })).status).toBe(200);
  expect((await request(`views/${shared.id}`, "GET", undefined, reader.key)).status).toBe(404);
  app.db.query("UPDATE workspace_members SET viewIds=? WHERE userId=?").run(JSON.stringify([shared.id]), reader.id);
  expect((await request(`views/${shared.id}`, "DELETE", { revision: 3 })).status).toBe(200);
  expect(app.db.query("SELECT viewIds FROM workspace_members WHERE userId=?").get(reader.id)).toEqual({ viewIds: "[]" });
});

test("shared board round trips preserve inaccessible cards and keep automation and sync provenance", async () => {
  const project = (await request("projects", "POST", { name: "Project", slug: "source" })).data.project;
  const hidden = await issue("# Hidden", { projectId: project.id }), visible = await issue("# Visible"), synced = await issue("# Synced", { projectId: project.id });
  const shared = await view(), writer = member({ scope: "all", permission: "write", issueAccess: "full" });
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(writer.id, project.id);
  let board = (await request(`views/${shared.id}/board`, "PATCH", { revision: 1, cards: [{ issueId: hidden.id, lane: "todo" }, { issueId: visible.id, lane: "todo" }], laneTriggers: { done: [{ type: "close" }] } })).data.board;
  expect((await request(`views/${shared.id}/board`, "GET", undefined, writer.key)).data.board.cards).toEqual([{ issueId: visible.id, lane: "todo" }]);
  const moved = await request(`views/${shared.id}/board`, "PATCH", { revision: board.revision, cards: [{ issueId: visible.id, lane: "done" }] }, writer.key);
  expect(moved.status).toBe(200); board = moved.data.board;
  expect((await request(`issues/${visible.id}`)).data.issue.state).toBe("closed");
  expect((await request(`views/${shared.id}/board`)).data.board.cards).toContainEqual({ issueId: hidden.id, lane: "todo" });
  expect((await request(`projects/${project.slug}/board/issues`, "POST", { issueIds: [synced.id], lane: "todo" })).status).toBe(200);
  board = (await request(`views/${shared.id}/board`, "PATCH", { revision: board.revision, projectSync: { projectId: project.id, laneMapping: { todo: "todo" } } })).data.board;
  expect(board.cards).toContainEqual({ issueId: synced.id, lane: "todo" });
  const roundTrip = await request(`views/${shared.id}/board`, "PATCH", { revision: board.revision, cards: board.cards });
  expect(roundTrip.status).toBe(200);
  expect(app.db.query("SELECT * FROM view_board_cards WHERE boardId=? AND issueId=?").get(shared.id, synced.id)).toBeNull();
  expect(app.db.query("SELECT * FROM view_board_synced_cards WHERE boardId=? AND issueId=?").get(shared.id, synced.id)).not.toBeNull();
});

test("shared canvas round trips preserve inaccessible roots, hidden IDs and positions; legacy alias never exposes shared state", async () => {
  const project = (await request("projects", "POST", { name: "Secret", slug: "secret" })).data.project;
  const secretLeaf = await issue("# Secret leaf", { projectId: project.id });
  const secret = await issue(`# Secret\nDepends on !${secretLeaf.number}`, { projectId: project.id }), visible = await issue("# Visible");
  const shared = await view("canvas"), writer = member({ ids: [shared.id], permission: "write" });
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(writer.id, project.id);
  const initial = { revision: 0, rootIds: [secret.id, visible.id], hiddenIds: [secretLeaf.id], positions: { [secret.id]: { x: 10, y: 20 }, [visible.id]: { x: 30, y: 40 } } };
  expect((await request(`views/${shared.id}/canvas`, "PUT", initial)).status).toBe(200);
  const filtered = await request(`views/${shared.id}/canvas`, "GET", undefined, writer.key);
  expect(filtered.data.canvas).toEqual({ rootIds: [visible.id], hiddenIds: [], positions: { [visible.id]: { x: 30, y: 40 } }, sides: {}, revision: 1 });
  expect((await request(`views/${shared.id}/canvas`, "PUT", { ...filtered.data.canvas, positions: { [visible.id]: { x: 50, y: 60 } } }, writer.key)).status).toBe(200);
  const complete = (await request(`views/${shared.id}/canvas`)).data.canvas;
  expect(complete.rootIds).toEqual([secret.id, visible.id]); expect(complete.hiddenIds).toEqual([secretLeaf.id]);
  expect(complete.positions[secret.id]).toEqual({ x: 10, y: 20 }); expect(complete.positions[visible.id]).toEqual({ x: 50, y: 60 });
  expect((await request(`views/${shared.id}`)).data.view.revision).toBe(2);
  expect((await request("me/canvas", "PUT", { ...emptyCanvas, rootIds: [visible.id] })).status).toBe(200);
  const legacy = app.db.query("SELECT id FROM views WHERE legacyCanvasUserId=?").get(owner) as { id: string };
  expect((await request(`views/${legacy.id}`, "PATCH", { revision: 1, visibility: "workspace" })).status).toBe(200);
  expect((await request("me/canvas")).data.canvas).toEqual(emptyCanvas);
  expect((await request(`views/${legacy.id}/canvas`)).data.canvas.rootIds).toEqual([visible.id]);
});

test("full board autosaves retain unchanged inaccessible sync and actions but validate edits and execution", async () => {
  const project = (await request("projects", "POST", { name: "Source", slug: "restricted-source" })).data.project;
  const target = await issue("# Source card", { projectId: project.id });
  const sync = { projectId: project.id, laneMapping: { todo: "todo" } };
  const actions = { done: [{ type: "moveToProject", lane: "todo" }] };
  const shared = await view();
  expect((await request(`views/${shared.id}/board`, "PATCH", { revision: 1, projectSync: sync, laneTriggers: actions })).status).toBe(200);
  const writer = member({ scope: "all", permission: "write", issueAccess: "read" });
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(writer.id, project.id);
  const loaded = (await request(`views/${shared.id}/board`, "GET", undefined, writer.key)).data.board;
  const { id, workspaceId, createdAt, updatedAt, ...config } = loaded;
  const saved = await request(`views/${shared.id}/board`, "PATCH", { ...config, search: "unrelated change" }, writer.key);
  expect(saved.status).toBe(200);
  expect(saved.data.board).toMatchObject({ projectSync: sync, laneTriggers: actions, search: "unrelated change" });
  expect((await request(`views/${shared.id}/board`, "PATCH", { revision: saved.data.board.revision,
    projectSync: { ...sync, laneMapping: { todo: "done" } } }, writer.key)).status).toBe(404);
  expect((await request(`views/${shared.id}/board`, "PATCH", { revision: saved.data.board.revision,
    laneTriggers: { done: [{ type: "moveToProject", lane: "done" }] } }, writer.key)).status).toBe(400);
  // Regaining read, not write, permits placement but must not authorize the
  // unchanged move-to-project action against the actual source issue.
  app.db.query("UPDATE workspace_project_access SET access='read' WHERE userId=? AND projectId=?").run(writer.id, project.id);
  expect((await request(`views/${shared.id}/board`, "PATCH", { revision: saved.data.board.revision,
    cards: [{ issueId: target.id, lane: "done" }] }, writer.key)).status).toBe(403);
  expect((await request(`views/${shared.id}/board`)).data.board.cards).toEqual([]);
});

test("shared canvas preserves coordinates of readable descendants reached only through inaccessible roots", async () => {
  const project = (await request("projects", "POST", { name: "Secret", slug: "secret-root" })).data.project;
  const descendant = await issue("# Public descendant"), publicRoot = await issue("# Public root");
  const secretRoot = await issue(`# Secret root\nDepends on !${descendant.number}`, { projectId: project.id });
  const shared = await view("canvas"), writer = member({ scope: "all", permission: "write" });
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(writer.id, project.id);
  expect((await request(`views/${shared.id}/canvas`, "PUT", { ...emptyCanvas, rootIds: [secretRoot.id, publicRoot.id],
    positions: { [secretRoot.id]: { x: 1, y: 2 }, [descendant.id]: { x: 3, y: 4 }, [publicRoot.id]: { x: 5, y: 6 } } })).status).toBe(200);
  expect((await request(`issues/${descendant.id}`, "GET", undefined, writer.key)).status).toBe(200);
  const projected = (await request(`views/${shared.id}/canvas`, "GET", undefined, writer.key)).data;
  expect(projected.issues.map((issue: any) => issue.id)).toEqual([publicRoot.id]);
  expect((await request(`views/${shared.id}/canvas`, "PUT", projected.canvas, writer.key)).status).toBe(200);
  expect((await request(`views/${shared.id}/canvas`)).data.canvas.positions[descendant.id]).toEqual({ x: 3, y: 4 });
  // A fully visible editor can still intentionally remove the branch and its
  // coordinates; preservation is limited to what this round trip did not show.
  const complete = (await request(`views/${shared.id}/canvas`)).data.canvas;
  expect((await request(`views/${shared.id}/canvas`, "PUT", { ...complete, rootIds: [publicRoot.id], positions: { [publicRoot.id]: { x: 7, y: 8 } } })).status).toBe(200);
  expect((await request(`views/${shared.id}/canvas`)).data.canvas.positions).toEqual({ [publicRoot.id]: { x: 7, y: 8 } });
});

test("canvas arrow sides are validated, saved as the editor saw them and kept for cards a save cannot show", async () => {
  const project = (await request("projects", "POST", { name: "Secret", slug: "secret-sides" })).data.project;
  const secret = await issue("# Secret", { projectId: project.id }), visible = await issue("# Visible"), other = await issue("# Other");
  const shared = await view("canvas"), writer = member({ ids: [shared.id], permission: "write" });
  app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(writer.id, project.id);
  const path = `views/${shared.id}/canvas`, roots = [secret.id, visible.id, other.id];
  for (const sides of [{ [visible.id]: { top: "up" } }, { [visible.id]: { middle: "dependents" } }, { [visible.id]: { top: null } }, { abc: { top: "dependents" } }, { [visible.id]: "dependents" }]) {
    expect((await request(path, "PUT", { ...emptyCanvas, rootIds: roots, sides })).status).toBe(400);
    expect((await request(`${path}/preview`, "POST", { ...emptyCanvas, rootIds: roots, sides })).status).toBe(400);
  }
  // Four sides of one kind, or none at all, are valid; sides of cards not shown are dropped.
  const sides = { [secret.id]: { top: "dependents", right: "dependents", bottom: "dependents", left: "dependents" }, [visible.id]: { bottom: "dependencies" }, [other.id]: {} };
  const first = await request(path, "PUT", { ...emptyCanvas, rootIds: roots, sides: { ...sides, "999999": { top: "dependents" } } });
  expect(first.status).toBe(200);
  expect(first.data.canvas.sides).toEqual(sides);
  // Previews and saves without sides (older clients and agents) keep the saved ones.
  expect((await request(`${path}/preview`, "POST", { rootIds: roots, positions: {}, revision: 1 })).data.canvas.sides).toEqual(sides);
  const second = await request(path, "PUT", { rootIds: roots, hiddenIds: [], positions: {}, revision: 1 });
  expect(second.data.canvas.sides).toEqual(sides);
  // Removing a card forgets its sides, so restoring it starts from the default, as the browser draft shows it.
  const hidden = await request(path, "PUT", { ...second.data.canvas, rootIds: [secret.id, visible.id], hiddenIds: [other.id] });
  expect(hidden.data.canvas.sides).toEqual({ [secret.id]: sides[secret.id], [visible.id]: sides[visible.id] });
  const restored = await request(path, "PUT", { ...hidden.data.canvas, sides: { ...hidden.data.canvas.sides, [other.id]: {} }, rootIds: roots, hiddenIds: [] });
  expect(restored.data.canvas.sides).toEqual(sides);
  const reset = await request(path, "PUT", { ...restored.data.canvas, rootIds: [secret.id, visible.id], hiddenIds: [other.id] });
  expect((await request(path, "PUT", { ...reset.data.canvas, rootIds: roots, hiddenIds: [] })).data.canvas.sides).not.toHaveProperty(other.id);
  // An editor who cannot read an issue neither sees nor erases its sides.
  const projected = await request(path, "GET", undefined, writer.key);
  expect(projected.data.canvas.sides).toEqual({ [visible.id]: sides[visible.id] });
  const edited = await request(path, "PUT", { ...projected.data.canvas, sides: { [visible.id]: { top: "dependents" }, [other.id]: { left: "dependencies" } } }, writer.key);
  expect(edited.status).toBe(200);
  expect(edited.data.canvas.sides).toEqual({ [visible.id]: { top: "dependents" }, [other.id]: { left: "dependencies" } });
  expect((await request(path)).data.canvas.sides).toEqual({ [secret.id]: sides[secret.id], [visible.id]: { top: "dependents" }, [other.id]: { left: "dependencies" } });
  // Clearing the canvas forgets every side the editor could see.
  const latest = (await request(path, "GET", undefined, writer.key)).data.canvas;
  expect((await request(path, "PUT", { ...latest, rootIds: [], hiddenIds: [], positions: {}, sides: {} }, writer.key)).status).toBe(200);
  expect(JSON.parse((app.db.query("SELECT config FROM views WHERE id=?").get(shared.id) as { config: string }).config).sides).toEqual({ [secret.id]: sides[secret.id] });
});

test("board and canvas recheck system role after awaited bodies while keeping view-owner rights", async () => {
  const secret = await issue("# Another user's secret");
  const actor = member({ systemRole: "admin", issueAccess: "none" });
  const board = await view("board", "private", actor.key), canvas = await view("canvas", "private", actor.key);
  const service = dependencyService(app.db, "http://localhost:3000");
  const automation = boardAutomation(app.db, service, () => {}, deadlineService(app.db, "http://localhost:3000", () => {}));
  const router = new Hono<AppEnv>();
  router.onError((error, c) => c.json({ error: error.message }, error instanceof HTTPException ? error.status : 500));
  router.use("*", async (c, next) => {
    c.set("user", { id: actor.id, name: "Actor", email: "actor@test.invalid", createdAt: timestamp, role: "admin", workspaceId: "default" });
    const json = c.req.json.bind(c.req);
    c.req.json = async () => {
      const body = await json();
      app.db.query("UPDATE users SET role='member' WHERE id=?").run(actor.id);
      return body;
    };
    await next();
  });
  registerViews(router, app.db, c => c.req.json(), automation);
  registerDependencyCanvas(router, app.db, service, () => { throw new Error("Demoted actor must not serialize secret issues"); });
  const response = await router.request(`/api/views/${board.id}/board`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: 1, cards: [{ issueId: secret.id, lane: "todo" }] }) });
  expect(response.status).toBe(404);
  expect(app.db.query("SELECT * FROM view_board_cards WHERE boardId=?").all(board.id)).toEqual([]);
  app.db.query("UPDATE users SET role='admin' WHERE id=?").run(actor.id);
  const canvasResponse = await router.request(`/api/views/${canvas.id}/canvas`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...emptyCanvas, rootIds: [secret.id] }) });
  expect(canvasResponse.status).toBe(200);
  expect((await canvasResponse.json()).canvas.rootIds).toEqual([]);
});

test("metadata and board mutations recheck grants after awaiting JSON, not only preflight", async () => {
  const shared = await view();
  const user = { id: owner, name: "Owner", email: `${owner}@test.invalid`, role: "member" as const, createdAt: timestamp, workspaceId: "default" };
  for (const [path, method, input] of [
    [`/api/views/${shared.id}`, "PATCH", { revision: 1, name: "Revoked" }],
    [`/api/views/${shared.id}`, "DELETE", { revision: 1 }],
    [`/api/views/${shared.id}/board`, "PATCH", { revision: 1, search: "Revoked" }],
    ["/api/views", "POST", { name: "Revoked", kind: "board" }],
  ] as const) {
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full') ON CONFLICT DO NOTHING").run(owner);
    const router = new Hono<AppEnv>();
    router.use("*", async (c, next) => { c.set("user", user); await next(); });
    router.onError((error, c) => c.json({ error: error.message }, error instanceof HTTPException ? error.status : 500));
    registerViews(router, app.db, async () => {
      await Promise.resolve(); app.db.query("DELETE FROM workspace_members WHERE userId=?").run(owner); return input;
    }, {} as BoardAutomation);
    expect((await router.request(path, { method })).status).toBe(404);
    expect(app.db.query("SELECT name,revision FROM views WHERE id=?").get(shared.id)).toEqual({ name: shared.name, revision: 1 });
  }
});
