import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import type { BoardProjectSync, Project, SavedBoard } from "../shared/types";

let directory: string, app: ReturnType<typeof createApp>, owner: string, key: string;
const timestamp = "2026-01-01T00:00:00.000Z";
function token(userId: string, scopes = '["read","write"]') {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Test", value.slice(0, 12), scopes, timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
function member(admin = false, issueAccess = "read") {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Member',?,'member',?)").run(id, `${id}@test.invalid`, timestamp);
  app.db.query(`INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewScope,viewPermission,viewIds) VALUES ('default',?,?,?,'all','write','[]')
    ON CONFLICT(workspaceId,userId) DO UPDATE SET role=excluded.role,defaultAccess=excluded.defaultAccess,viewScope=excluded.viewScope,viewPermission=excluded.viewPermission`)
    .run(id, admin ? "admin" : "member", issueAccess);
  return { id, key: token(id) };
}
function grant(userId: string, projectId: string, access: string) {
  app.db.query(`INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,?)
    ON CONFLICT(workspaceId,userId,projectId) DO UPDATE SET access=excluded.access`).run(userId, projectId, access);
}
async function request(path: string, method = "GET", body?: unknown, bearer = key, workspace = "test") {
  const response = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": workspace }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function project(name: string): Promise<Project> {
  const response = await request("projects", "POST", { name, slug: name });
  expect(response.status).toBe(200); return response.data.project;
}
async function issue(source: Project, name: string, lane?: string, bearer = key, state = "open") {
  const result = await request("issues", "POST", { body: `# ${name}`, projectId: source.id, ...(lane ? { lane } : {}), state }, bearer);
  expect(result.status).toBe(200); return result.data.issue;
}
const source = (project: Project, laneMapping: Record<string, string> = { todo: "todo", in_progress: "in_progress", done: "done" }): BoardProjectSync => ({ projectId: project.id, laneMapping });
async function createBoard(projectSync: SavedBoard["projectSync"], path = "workspace-boards", extra = {}): Promise<SavedBoard> {
  const result = await request(path, "POST", { name: "Combined", projectSync, ...extra });
  expect(result.status).toBe(201); return result.data.board;
}
async function getBoard(id: string, bearer = key): Promise<SavedBoard> {
  const result = await request(`views/${id}/board`, "GET", undefined, bearer);
  expect(result.status).toBe(200); return result.data.board;
}
async function patch(board: SavedBoard, changes: object, bearer = key): Promise<SavedBoard> {
  const result = await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, ...changes }, bearer);
  expect(result.status).toBe(200); return result.data.board;
}
function config(board: SavedBoard) {
  const { id, workspaceId, createdAt, updatedAt, ...config } = board;
  return config;
}
const cache = (id: string) => app.db.query("SELECT issueId,lane,position FROM view_board_synced_cards WHERE boardId=? ORDER BY position,issueId").all(id);
const stored = (id: string) => app.db.query("SELECT * FROM views WHERE id=?").get(id);
const sideEffects = () => ({ issues: app.db.query("SELECT id,body,closedAt,updatedAt,projectId FROM issues ORDER BY id").all(),
  history: app.db.query("SELECT * FROM issue_history ORDER BY id").all(), comments: app.db.query("SELECT * FROM comments ORDER BY id").all(),
  placements: app.db.query("SELECT * FROM board_issues ORDER BY issueId").all() });

beforeEach(() => {
  // This exact per-test path is the resource manifest; never remove a shared prefix.
  directory = mkdtempSync(join(tmpdir(), "threadline-multi-sync-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 27).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  const creator = member(true, "full"); owner = creator.id; key = creator.key;
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test.each(["me/boards", "workspace-boards"])("%s pulls independent sources, mappings and saved order without lane actions", async (path) => {
  const a = await project("alpha"), b = await project("beta");
  const a1 = await issue(a, "A first", "todo"), a2 = await issue(a, "A second", "todo");
  const b1 = await issue(b, "B first", "done"), b2 = await issue(b, "B second", "done");
  const unmapped = await issue(b, "Unmapped", "todo");
  expect((await request(`projects/${a.slug}/board/issues/reorder`, "POST", { issueIds: [a2.id], lane: "todo", beforeIssueId: a1.id })).status).toBe(200);
  // Sparse/large project positions only order the import; they are never copied.
  app.db.query("UPDATE board_issues SET position=position+1000000000 WHERE projectId=?").run(a.id);
  const before = sideEffects();
  // Pulls run no actions, and a mirrored lane never pushes a pulled card back to its project.
  let board = await createBoard([source(b, { done: "todo" }), source(a, { todo: "todo" })], path, {
    laneTriggers: { todo: [{ type: "close" }, { type: "comment", body: "Should not run" }, { type: "addTags", tags: ["pulled"] }], done: [{ type: "moveToProject", lane: "done" }] },
  });
  expect(board.cards).toEqual([b1, b2, a2, a1].map((i) => ({ issueId: i.id, lane: "todo" })));
  expect(board.cards.some((card) => card.issueId === unmapped.id)).toBe(false);
  expect(cache(board.id).map((card: any) => card.position)).toEqual([0, 1, 2, 3]);
  expect((await request(path)).data.boards[0].cards).toEqual(board.cards);
  expect((await getBoard(board.id)).revision).toBe(board.revision);
  expect(sideEffects()).toEqual(before);
  const fresh = await issue(b, "B later", "done");
  const beforePull = sideEffects();
  board = await getBoard(board.id);
  expect(board.revision).toBe(2);
  // New source cards join the end of their lane; existing cards keep the board's order.
  expect(board.cards.map((card) => card.issueId)).toEqual([b1.id, b2.id, a2.id, a1.id, fresh.id]);
  expect(sideEffects()).toEqual(beforePull);
  // Source order only orders future imports: cards already on the board stay put.
  board = await patch(board, { projectSync: [source(a, { todo: "todo" }), source(b, { done: "todo" })] });
  expect(board.cards.map((card) => card.issueId)).toEqual([b1.id, b2.id, a2.id, a1.id, fresh.id]);
  expect((await getBoard(board.id)).revision).toBe(board.revision);
});

test("the board view owns card order: reordering synced lanes persists without actions or project changes", async () => {
  const a = await project("alpha"), other = await project("other");
  const a1 = await issue(a, "A one", "todo"), a2 = await issue(a, "A two", "todo"), a3 = await issue(a, "A three", "todo");
  const d1 = await issue(a, "Done one", "done"), d2 = await issue(a, "Done two", "done");
  const manual = await issue(other, "Manual", "todo");
  const order = (board: SavedBoard, lane: string) => board.cards.filter((card) => card.lane === lane).map((card) => card.issueId);
  let board = await createBoard([source(a, { todo: "todo", done: "done" })], "workspace-boards", { cards: [{ issueId: manual.id, lane: "todo" }] });
  // Both lanes mirror alpha; any action or mirrored move would show up in the side effects.
  board = await patch(board, { laneTriggers: { todo: [{ type: "addTags", tags: ["entered"] }, { type: "comment", body: "Entered todo" }], done: [{ type: "close" }] } });
  expect(order(board, "todo")).toEqual([manual.id, a1.id, a2.id, a3.id]);
  expect(order(board, "done")).toEqual([d1.id, d2.id]);
  const before = sideEffects();
  // Reverse both lanes: synced and manual cards alike keep their new order.
  board = await patch(board, { cards: [...board.cards].reverse() });
  expect(order(board, "todo")).toEqual([a3.id, a2.id, a1.id, manual.id]);
  expect(order(board, "done")).toEqual([d2.id, d1.id]);
  expect(sideEffects()).toEqual(before);
  // Pulls keep the board's order without a new revision.
  let pulled = await getBoard(board.id);
  expect(pulled.cards).toEqual(board.cards); expect(pulled.revision).toBe(board.revision);
  // Reordering the project board neither reorders the board view nor changes its revision.
  expect((await request(`projects/${a.slug}/board/issues/reorder`, "POST", { issueIds: [a1.id], lane: "todo", beforeIssueId: a3.id })).status).toBe(200);
  pulled = await getBoard(board.id);
  expect(pulled.cards).toEqual(board.cards); expect(pulled.revision).toBe(board.revision);
  // A single synced card can move to the top of its lane, and stays there.
  const beforeTop = sideEffects();
  board = await patch(pulled, { cards: [board.cards.find((card) => card.issueId === a1.id)!, ...board.cards.filter((card) => card.issueId !== a1.id)] });
  expect(order(board, "todo")).toEqual([a1.id, a3.id, a2.id, manual.id]);
  expect(order(await getBoard(board.id), "todo")).toEqual([a1.id, a3.id, a2.id, manual.id]);
  expect(sideEffects()).toEqual(beforeTop);
  // New and relocated source cards are appended to their lane; the rest keep the board's order.
  const a4 = await issue(a, "A four", "todo");
  expect((await request(`projects/${a.slug}/board/issues/${a3.id}`, "PATCH", { lane: "done" })).status).toBe(200);
  pulled = await getBoard(board.id);
  expect(pulled.revision).toBe(board.revision + 1);
  expect(order(pulled, "todo")).toEqual([a1.id, a2.id, manual.id, a4.id]);
  expect(order(pulled, "done")).toEqual([d2.id, d1.id, a3.id]);
});

test("a card moved into a mirrored lane keeps its drop position after its project card follows", async () => {
  const a = await project("alpha");
  const a1 = await issue(a, "A one", "todo"), a2 = await issue(a, "A two", "todo");
  const d1 = await issue(a, "Done one", "done"), d2 = await issue(a, "Done two", "done");
  const order = (board: SavedBoard, lane: string) => board.cards.filter((card) => card.lane === lane).map((card) => card.issueId);
  let board = await createBoard([source(a, { todo: "todo", done: "done" })]);
  // Drop a2 between the two done cards.
  const cards = board.cards.filter((card) => card.issueId !== a2.id);
  cards.splice(cards.findIndex((card) => card.issueId === d2.id), 0, { issueId: a2.id, lane: "done" });
  const result = await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, cards });
  expect(result.status).toBe(200);
  expect(result.data.projectMoves).toEqual([{ issueId: a2.id, lane: "done", projectId: a.id, projectLane: "done", result: "moved", from: "todo" }]);
  board = result.data.board;
  expect(order(board, "done")).toEqual([d1.id, a2.id, d2.id]);
  expect(order(board, "todo")).toEqual([a1.id]);
  // The project board appends independently; the board view keeps the drop position.
  const projectOrder = (await request(`projects/${a.slug}/board`)).data.board.cards.filter((card: { lane: string }) => card.lane === "done").map((card: { issueId: string }) => card.issueId);
  expect(projectOrder).toEqual([d1.id, d2.id, a2.id]);
  expect(order(await getBoard(board.id), "done")).toEqual([d1.id, a2.id, d2.id]);
  expect((await getBoard(board.id)).revision).toBe(board.revision);
});

test("legacy object, omitted, empty array and null wire shapes survive reads and writes", async () => {
  const a = await project("legacy");
  const card = await issue(a, "Legacy", "todo");
  let board = await createBoard(source(a));
  expect(board.projectSync).toEqual(source(a));
  board = await patch(board, { search: "preserve shape" });
  expect(board.projectSync).toEqual(source(a));
  board = await patch(board, { ...config(board) });
  expect(Array.isArray(board.projectSync)).toBe(false);
  expect(board.cards).toEqual([{ issueId: card.id, lane: "todo" }]);
  board = await patch(board, { projectSync: [source(a)] });
  expect(board.projectSync).toEqual([source(a)]);
  board = await patch(board, { projectSync: [] });
  expect(board.projectSync).toEqual([]); expect(board.cards).toEqual([]); expect(cache(board.id)).toEqual([]);
  board = await patch(board, { projectSync: null });
  expect(board.projectSync).toBeNull();
  const unsynced = await createBoard(undefined);
  expect(Object.hasOwn(unsynced, "projectSync")).toBe(false);
});

test("source removal, disabled mappings and null clear only synced provenance; manual overlays return", async () => {
  const a = await project("alpha"), b = await project("beta");
  const manual = await issue(a, "Manual and synced", "todo"), syncOnly = await issue(a, "Only synced", "todo"), other = await issue(b, "Other", "todo");
  let board = await createBoard(null, "workspace-boards", { cards: [{ issueId: manual.id, lane: "done" }] });
  board = await patch(board, { projectSync: [source(a), source(b)] });
  expect(board.cards).toContainEqual({ issueId: manual.id, lane: "todo" });
  board = await patch(board, { ...config(board), search: "round trip" });
  expect(app.db.query("SELECT issueId,lane FROM view_board_cards WHERE boardId=?").all(board.id)).toEqual([{ issueId: Number(manual.id), lane: "done" }]);
  board = await patch(board, { projectSync: [source(b)] });
  expect(board.cards).toEqual([{ issueId: manual.id, lane: "done" }, { issueId: other.id, lane: "todo" }]);
  expect(board.cards.some((card) => card.issueId === syncOnly.id)).toBe(false);
  board = await patch(board, { projectSync: [source(a), source(b, {})] });
  expect(board.cards.map((card) => card.issueId)).toEqual([manual.id, syncOnly.id]);
  board = await patch(board, { projectSync: null });
  expect(board.cards).toEqual([{ issueId: manual.id, lane: "done" }]); expect(cache(board.id)).toEqual([]);
});

test("source moves/removals refresh all mappings and reject stale saves after committing the pull", async () => {
  const a = await project("alpha"), b = await project("beta");
  const one = await issue(a, "One", "todo"), two = await issue(b, "Two", "todo");
  const board = await createBoard([source(a), source(b, { todo: "done", done: "todo" })]);
  await request(`projects/${a.slug}/board/issues/${one.id}`, "PATCH", { lane: "in_progress" });
  await request(`projects/${b.slug}/board/issues/${two.id}`, "PATCH", { lane: "done" });
  const stale = await request(`views/${board.id}/board`, "PATCH", { ...config(board), search: "must not save" });
  expect(stale.status).toBe(409);
  let current = await getBoard(board.id);
  expect(current.revision).toBe(board.revision + 1); expect(current.search).toBe("");
  expect(current.cards).toEqual([{ issueId: one.id, lane: "in_progress" }, { issueId: two.id, lane: "todo" }]);
  await request(`projects/${a.slug}/board/issues/${one.id}`, "DELETE");
  current = await getBoard(board.id);
  expect(current.cards).toEqual([{ issueId: two.id, lane: "todo" }]);
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: current.revision - 1, projectSync: null })).status).toBe(409);
  expect((await getBoard(board.id)).projectSync).toEqual(board.projectSync);
});

test("destination deletion cleans every inherited mapping and manual fallback without actions", async () => {
  const a = await project("alpha"), b = await project("beta"), lane = `custom_${randomUUID()}`;
  const one = await issue(a, "One", "todo"), two = await issue(b, "Two", "todo");
  let board = await createBoard([source(a, { todo: lane }), source(b, { todo: lane })], "workspace-boards", {
    lanes: ["todo", lane, "done"], customLanes: [{ value: lane, label: "review" }], cards: [{ issueId: one.id, lane }],
  });
  board = await patch(board, { laneTriggers: { todo: [{ type: "close" }] } });
  const before = sideEffects();
  board = await patch(board, { lanes: ["todo", "done"], customLanes: [], cards: board.cards.map((card) => ({ ...card, lane: "todo" })) });
  expect(board.projectSync).toEqual([source(a, {}), source(b, {})]);
  expect(board.cards).toEqual([{ issueId: one.id, lane: "todo" }]); expect(cache(board.id)).toEqual([]);
  expect(sideEffects()).toEqual(before);
  expect((await request(`issues/${two.id}`)).data.issue.state).toBe("open");
});

test.each([false, true])("destination deletion prunes inaccessible sources without new access (explicit config=%s)", async (explicit) => {
  const a = await project("alpha"), b = await project("beta"), lane = `custom_${randomUUID()}`;
  const one = await issue(a, "One", "todo"), two = await issue(b, "Two", "todo"), keep = await issue(b, "Keep", "done");
  let board = await createBoard([source(a, { todo: lane }), source(b, { todo: lane, done: "done" })], "workspace-boards", {
    lanes: ["todo", lane, "done"], customLanes: [{ value: lane, label: "review" }], cards: [{ issueId: two.id, lane }],
  });
  const editor = member(); grant(editor.id, b.id, "none");
  board = await getBoard(board.id, editor.key);
  // Arbitrary hidden-source mapping edits are still forbidden.
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision,
    projectSync: [source(a, { todo: lane }), source(b, { done: "done" })] }, editor.key)).status).toBe(404);
  const before = sideEffects();
  board = await patch(board, { lanes: ["todo", "done"], customLanes: [],
    ...(explicit ? { projectSync: [source(a, {}), source(b, { done: "done" })], cards: board.cards.map((card) => ({ ...card, lane: "todo" })) } : {}) }, editor.key);
  expect(board.projectSync).toEqual([source(a, {}), source(b, { done: "done" })]);
  expect(board.cards).toEqual([]);
  // The hidden source's cached card keeps its board position (imported after one and two).
  expect(cache(board.id)).toEqual([{ issueId: Number(keep.id), lane: "done", position: 2 }]);
  const complete = await getBoard(board.id);
  expect(complete.revision).toBe(board.revision);
  expect(complete.cards).toEqual([{ issueId: two.id, lane: "todo" }, { issueId: keep.id, lane: "done" }]);
  expect(complete.cards.some((card) => card.issueId === one.id)).toBe(false);
  expect(sideEffects()).toEqual(before);
});

test("deleted source lanes are ignored on pull; changed mappings still require active lanes", async () => {
  const a = await project("alpha"), b = await project("beta");
  const one = await issue(a, "One", "todo"), two = await issue(b, "Two", "todo");
  let board = await createBoard([source(a, { todo: "todo" }), source(b, { todo: "done" })]);
  expect((await request(`projects/${a.slug}/board/lanes/todo`, "DELETE")).status).toBe(200);
  board = await getBoard(board.id);
  expect(board.cards).toEqual([{ issueId: two.id, lane: "done" }]);
  // Unchanged stale configuration is safe to round-trip, like inaccessible config.
  board = await patch(board, { projectSync: board.projectSync, search: "unchanged mapping" });
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, projectSync: [source(a, { todo: "done" }), source(b)] })).status).toBe(400);
  expect((await request(`issues/${one.id}`)).data.issue.state).toBe("open");
});

test("partial ACL readers refresh accessible sources while retaining hidden cache and stable revisions", async () => {
  const a = await project("alpha"), b = await project("beta");
  const one = await issue(a, "One", "todo"), two = await issue(b, "Two", "todo");
  let board = await createBoard([source(a), source(b)]);
  const readerA = member(), readerB = member(); grant(readerA.id, b.id, "none"); grant(readerB.id, a.id, "none");
  const row = (issueId: string) => cache(board.id).find((card: any) => card.issueId === Number(issueId));
  const hidden = row(two.id);
  await request(`projects/${a.slug}/board/issues/${one.id}`, "PATCH", { lane: "done" });
  await request(`projects/${b.slug}/board/issues/${two.id}`, "PATCH", { lane: "in_progress" });
  board = await getBoard(board.id, readerA.key);
  expect(board.cards).toEqual([{ issueId: one.id, lane: "done" }]); expect(board.revision).toBe(2); expect(row(two.id)).toEqual(hidden);
  board = await getBoard(board.id, readerB.key);
  expect(board.cards).toEqual([{ issueId: two.id, lane: "in_progress" }]); expect(board.revision).toBe(3);
  const complete = cache(board.id);
  for (const bearer of [readerA.key, readerB.key, key, readerB.key, readerA.key]) {
    expect((await getBoard(board.id, bearer)).revision).toBe(3); expect(cache(board.id)).toEqual(complete);
  }
  // Same full-config save and accessible-source edit must not require hidden rights.
  board = await getBoard(board.id, readerA.key);
  board = await patch(board, { ...config(board), search: "roundtrip" }, readerA.key);
  board = await patch(board, { projectSync: [source(a, { todo: "done", done: "todo" }), source(b)] }, readerA.key);
  expect(board.cards).toEqual([{ issueId: one.id, lane: "todo" }]); expect(row(two.id)).toEqual(complete.find((card: any) => card.issueId === Number(two.id)));
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, projectSync: [source(a), source(b, { todo: "done" })] }, readerA.key)).status).toBe(404);
  // Array reordering never reorders cards; unchanged hidden sources stay valid.
  board = await patch(board, { projectSync: [source(b), source(a, { todo: "done", done: "todo" })] }, readerA.key);
  expect((await getBoard(board.id)).revision).toBe(board.revision);
  board = await patch(board, { projectSync: [source(a)] }, readerA.key);
  expect(cache(board.id).map((card: any) => card.issueId)).toEqual([Number(one.id)]);
  expect((await getBoard(board.id, readerB.key)).cards).toEqual([]);
});

test("issue ACLs, drafts, manual fallback and legacy-to-array unavailable round trips remain isolated", async () => {
  const a = await project("alpha"), b = await project("beta"), restricted = member(false, "create-issue");
  const hidden = await issue(a, "Other author's published", "todo"), own = await issue(a, "My published", "todo", restricted.key);
  const draft = await issue(a, "My draft", undefined, restricted.key, "draft");
  let board = await createBoard([source(a), source(b)]);
  expect((await getBoard(board.id, restricted.key)).cards).toEqual([{ issueId: own.id, lane: "todo" }]);
  const before = cache(board.id);
  for (const bearer of [restricted.key, key, restricted.key]) expect((await getBoard(board.id, bearer)).revision).toBe(board.revision);
  expect(cache(board.id)).toEqual(before);
  board = await patch(board, { cards: [{ issueId: own.id, lane: "todo" }, { issueId: draft.id, lane: "done" }] }, restricted.key);
  expect((await getBoard(board.id, restricted.key)).cards).toContainEqual({ issueId: draft.id, lane: "done" });
  expect((await getBoard(board.id)).cards.some((card) => card.issueId === draft.id)).toBe(false);
  expect((await getBoard(board.id)).cards).toContainEqual({ issueId: hidden.id, lane: "todo" });
  // A readable manual draft must never be swallowed by retained synced provenance.
  app.db.query("INSERT INTO view_board_synced_cards VALUES (?,?,?,?)").run(board.id, draft.id, "todo", 3);
  expect((await getBoard(board.id, restricted.key)).cards).toContainEqual({ issueId: draft.id, lane: "done" });
  let legacy = await createBoard(source(a)); grant(restricted.id, a.id, "none");
  legacy = await getBoard(legacy.id, restricted.key);
  legacy = await patch(legacy, { projectSync: [source(a), source(b)] }, restricted.key);
  expect(legacy.cards).toEqual([]); expect(legacy.projectSync).toEqual([source(a), source(b)]);
  legacy = await patch(legacy, { projectSync: [] }, restricted.key);
  expect(cache(legacy.id)).toEqual([]);
});

test("private/shared routes enforce workspace scope, source access, unique sources and independent lane validation", async () => {
  const a = await project("alpha"), b = await project("beta"), reader = member();
  const personal = await createBoard([source(a), source(b)], "me/boards");
  expect((await request(`views/${personal.id}/board`, "GET", undefined, reader.key)).status).toBe(404);
  expect((await request(`views/${personal.id}/board`, "PATCH", { revision: 1, projectSync: null }, reader.key)).status).toBe(404);
  const board = await createBoard([source(a), source(b)]);
  const initial = stored(board.id), initialCache = cache(board.id);
  const invalidSources = [
    { value: [source(a), source(a)], status: 400 },
    { value: [source(a), source(b, { nonexistent: "todo" })], status: 400 },
    { value: [source(a), source(b, { todo: "unknown" })], status: 400 },
    { value: [{ ...source(a), unknown: true }], status: 400 },
    { value: [null], status: 400 },
    { value: "invalid", status: 400 },
    { value: [source(a), { projectId: "missing", laneMapping: {} }], status: 404 },
  ];
  for (const { value: projectSync, status } of invalidSources) {
    expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, projectSync })).status).toBe(status);
    expect(stored(board.id)).toEqual(initial); expect(cache(board.id)).toEqual(initialCache);
  }
  grant(reader.id, b.id, "none");
  expect((await request("workspace-boards", "POST", { name: "Denied", projectSync: [source(a), source(b)] }, reader.key)).status).toBe(404);
  app.db.exec("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('foreign','foreign','Foreign','public','2026')");
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('foreign',?,'admin','full')").run(owner);
  const foreign = (await request("projects", "POST", { name: "Foreign", slug: "foreign" }, key, "foreign")).data.project;
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, projectSync: [source(a), source(foreign)] })).status).toBe(404);
  expect((await request(`views/${board.id}/board`, "GET", undefined, key, "foreign")).status).toBe(404);
  expect((await request(`projects/${a.slug}/board`, "PATCH", { lanes: ["todo", "done"], projectSync: [source(b)] })).status).toBe(400);
});

test("configuration accepts 30 sources but rejects 31 atomically", async () => {
  const sources: BoardProjectSync[] = [];
  for (let i = 0; i < 31; i++) sources.push(source(await project(`project-${i}`), {}));
  const board = await createBoard(sources.slice(0, 30));
  expect((board.projectSync as BoardProjectSync[]).length).toBe(30);
  const initial = stored(board.id);
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, projectSync: sources })).status).toBe(400);
  expect(stored(board.id)).toEqual(initial);
  expect((await request("me/boards", "POST", { name: "Too many", projectSync: sources })).status).toBe(400);
});

test("aggregate source limit is 10000, counts unmapped cards, and leaves cache/config untouched on overflow", async () => {
  const a = await project("alpha"), b = await project("beta");
  const seed = (p: Project, count: number, start: number) => app.db.transaction(() => {
    const insert = app.db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId,projectId) VALUES (?,'Bound','# Bound','todo','normal','[]',?,?,?,'default',?)");
    const place = app.db.query("INSERT INTO board_issues(projectId,issueId,lane,position) VALUES (?,?,'todo',?)");
    for (let i = 0; i < count; i++) {
      const result = insert.run(start + i, owner, timestamp, timestamp, p.id);
      place.run(p.id, result.lastInsertRowid, i * 1000000);
    }
  }).immediate();
  seed(a, 5000, 1); seed(b, 5000, 5001);
  let board = await createBoard([source(a), source(b)]);
  expect(board.cards.length).toBe(10000);
  expect(new Set(cache(board.id).map((card: any) => card.position)).size).toBe(10000);
  const initial = stored(board.id), initialCache = cache(board.id);
  seed(b, 1, 10001);
  expect((await request(`views/${board.id}/board`)).status).toBe(413);
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, search: "overflow" })).status).toBe(413);
  expect(stored(board.id)).toEqual(initial); expect(cache(board.id)).toEqual(initialCache);
  // An unmapped source still counts: prevent unbounded scanning hidden behind {}.
  const totalViews = app.db.query("SELECT count(*) AS n FROM views").get();
  expect((await request("workspace-boards", "POST", { name: "Overflow", projectSync: [source(a, {}), source(b, {})] })).status).toBe(413);
  expect(app.db.query("SELECT count(*) AS n FROM views").get()).toEqual(totalViews);
  // Cached inaccessible source does not prevent refresh of a readable source;
  // unknown new placements in inaccessible projects aren't scanned or leaked.
  const reader = member(); grant(reader.id, b.id, "none");
  board = await getBoard(board.id, reader.key); expect(board.cards.length).toBe(5000);
  expect(board.revision).toBe(1); expect(cache(board.id)).toEqual(initialCache);
  const other = await createBoard(source(a)); const otherBefore = stored(other.id), otherCache = cache(other.id);
  expect((await request(`views/${other.id}/board`, "PATCH", { revision: other.revision, projectSync: [source(a), source(b)] })).status).toBe(413);
  expect(stored(other.id)).toEqual(otherBefore); expect(cache(other.id)).toEqual(otherCache);
}, 30000);

test("project transfers invalidate old sync membership without adopting it as manual", async () => {
  const a = await project("alpha"), b = await project("beta");
  const card = await issue(a, "Transfer", "todo");
  let board = await createBoard([source(a), source(b, { todo: "done" })]);
  expect(() => app.db.query("INSERT INTO board_issues(projectId,issueId,lane,position) VALUES (?,?,'todo',1)").run(b.id, card.id)).toThrow();
  expect((await request(`issues/${card.id}`, "PATCH", { projectId: b.id })).status).toBe(200);
  board = await getBoard(board.id); expect(board.cards).toEqual([]);
  expect((await request(`projects/${b.slug}/board/issues`, "POST", { issueIds: [card.id], lane: "todo" })).status).toBe(200);
  board = await getBoard(board.id); expect(board.cards).toEqual([{ issueId: card.id, lane: "done" }]);
  expect(app.db.query("SELECT * FROM view_board_cards WHERE boardId=?").all(board.id)).toEqual([]);
  expect(app.db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
