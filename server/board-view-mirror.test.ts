import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import type { BoardLaneAction, BoardProjectMove, BoardProjectSync, Project, SavedBoard } from "../shared/types";

// Local-only regression coverage for board-view lanes that mirror project-board lanes.
// Each test owns exactly its mkdtemp directory.
let directory: string, app: ReturnType<typeof createApp>, key: string;
const timestamp = "2026-01-01T00:00:00.000Z";
function member(role: "admin" | "member", issueAccess: string) {
  const id = randomUUID(), value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Member',?,'member',?)").run(id, `${id}@test.invalid`, timestamp);
  app.db.query(`INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewScope,viewPermission,viewIds) VALUES ('default',?,?,?,'all','write','[]')
    ON CONFLICT(workspaceId,userId) DO UPDATE SET role=excluded.role,defaultAccess=excluded.defaultAccess`).run(id, role, issueAccess);
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), id, createHash("sha256").update(value).digest("hex"), "Test", value.slice(0, 12), '["read","write"]', timestamp, "2099-01-01T00:00:00.000Z");
  return { id, key: value };
}
async function request(path: string, method = "GET", body?: unknown, bearer = key) {
  const response = await app.request(`/api/${path}`, { method, headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function project(slug: string): Promise<Project> {
  const result = await request("projects", "POST", { name: slug, slug });
  expect(result.status).toBe(200); return result.data.project;
}
async function issue(source: Project, title: string, lane?: string, state = "open") {
  const result = await request("issues", "POST", { body: `# ${title}`, projectId: source.id, ...(lane ? { lane } : {}), state });
  expect(result.status).toBe(200); return result.data.issue as { id: string; number: number };
}
const source = (p: Project, laneMapping: Record<string, string>): BoardProjectSync => ({ projectId: p.id, laneMapping });
async function createBoard(body: object, path = "workspace-boards"): Promise<SavedBoard> {
  const result = await request(path, "POST", { name: "Mirror", ...body });
  expect(result.status).toBe(201); return result.data.board;
}
type Saved = { board: SavedBoard; projectMoves: BoardProjectMove[] };
async function patch(board: SavedBoard, changes: object, bearer = key): Promise<Saved> {
  const result = await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, ...changes }, bearer);
  expect(result.status).toBe(200); return result.data;
}
const getBoard = async (id: string, bearer = key): Promise<SavedBoard> => (await request(`views/${id}/board`, "GET", undefined, bearer)).data.board;
const placements = async (p: Project) => lanes((await request(`projects/${p.slug}/board`)).data.board.cards);
/** Placement by issue ID; order within lanes is covered by the sync suites. */
const lanes = (cards: { issueId: string; lane: string }[]) => Object.fromEntries(cards.map((card) => [card.issueId, card.lane]));
const move = (board: SavedBoard, ids: string[], lane: string) => board.cards.map((card) => ids.includes(card.issueId) ? { ...card, lane } : card);
const laneHistory = async (id: string) => ((await request(`issues/${id}/history`)).data.history as { changes: { field: string; before: unknown; after: unknown }[] }[])
  .flatMap((entry) => entry.changes.filter((change) => change.field === "boardLane").map((change) => [change.before, change.after]));

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-board-mirror-test-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 31).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  key = member("admin", "full").key;
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("moving cards into a mirrored lane moves each issue to its own project's mapped lane", async () => {
  const alpha = await project("alpha"), beta = await project("beta"), qa = `custom_${randomUUID()}`;
  expect((await request(`projects/${beta.slug}/board`, "PATCH", { lanes: ["todo", "in_progress", qa, "done"], customLanes: [{ value: qa, label: "qa" }] })).status).toBe(200);
  const a1 = await issue(alpha, "Alpha one", "todo"), b1 = await issue(beta, "Beta one", "todo"), stay = await issue(alpha, "Stays", "todo");
  // Done mirrors different lanes of each project; done of beta is not mapped anywhere.
  const board = await createBoard({ projectSync: [source(alpha, { todo: "todo", done: "done" }), source(beta, { todo: "todo", [qa]: "done" })] });
  expect(board.cards.map((card) => card.issueId)).toEqual([a1.id, stay.id, b1.id]);
  const saved = await patch(board, { cards: move(board, [a1.id, b1.id], "done") });
  expect(saved.projectMoves).toEqual([
    { issueId: a1.id, lane: "done", projectId: alpha.id, projectLane: "done", result: "moved", from: "todo" },
    { issueId: b1.id, lane: "done", projectId: beta.id, projectLane: qa, result: "moved", from: "todo" },
  ]);
  // The pull in the same response keeps the move instead of reverting it.
  expect(lanes(saved.board.cards)).toEqual({ [stay.id]: "todo", [a1.id]: "done", [b1.id]: "done" });
  expect(await placements(alpha)).toEqual({ [stay.id]: "todo", [a1.id]: "done" });
  expect(await placements(beta)).toEqual({ [b1.id]: qa });
  expect(await laneHistory(a1.id)).toContainEqual(["todo", "done"]);
  // Reordering within a lane neither runs actions nor moves project cards.
  const reordered = await patch(saved.board, { cards: [...saved.board.cards].reverse() });
  expect(reordered.projectMoves).toEqual([]);
  expect(await placements(alpha)).toEqual({ [stay.id]: "todo", [a1.id]: "done" });
});

test("added cards of mirrored projects join their project board; other issues are reported, not moved", async () => {
  const alpha = await project("alpha"), gamma = await project("gamma");
  const offBoard = await issue(alpha, "Off board"), other = await issue(gamma, "Other project", "done"), draft = await issue(alpha, "My draft", undefined, "draft");
  const board = await createBoard({ projectSync: source(alpha, { todo: "todo", done: "done" }) });
  const saved = await patch(board, { cards: [offBoard, other, draft].map((item) => ({ issueId: item.id, lane: "todo" })) });
  expect(saved.projectMoves).toEqual([
    { issueId: offBoard.id, lane: "todo", projectId: alpha.id, projectLane: "todo", result: "moved", from: null },
    { issueId: other.id, lane: "todo", projectId: gamma.id, projectLane: null, result: "skipped", reason: "notMapped" },
    { issueId: draft.id, lane: "todo", projectId: alpha.id, projectLane: "todo", result: "skipped", reason: "draft" },
  ]);
  expect(await placements(alpha)).toEqual({ [offBoard.id]: "todo" });
  expect(await placements(gamma)).toEqual({ [other.id]: "done" });
  // Creating a board with cards mirrors them too.
  const created = await request("workspace-boards", "POST", { name: "Created", projectSync: source(alpha, { todo: "todo", done: "done" }), cards: [{ issueId: offBoard.id, lane: "done" }] });
  expect(created.status).toBe(201);
  expect(created.data.projectMoves).toEqual([{ issueId: offBoard.id, lane: "done", projectId: alpha.id, projectLane: "done", result: "moved", from: "todo" }]);
});

test("best effort: missing edit access, archived projects and unavailable lanes keep the project placement", async () => {
  const alpha = await project("alpha");
  const one = await issue(alpha, "One", "todo"), two = await issue(alpha, "Two", "todo");
  const board = await createBoard({ projectSync: source(alpha, { todo: "todo", in_progress: "in_progress", done: "done" }) });
  // A reader can arrange a shared board's cards, but not move the issues themselves.
  const reader = member("member", "read");
  const denied = await patch(await getBoard(board.id, reader.key), { cards: move(board, [one.id], "done") }, reader.key);
  expect(denied.projectMoves).toEqual([{ issueId: one.id, lane: "done", projectId: alpha.id, projectLane: "done", result: "skipped", reason: "permission" }]);
  expect(denied.board.cards).toContainEqual({ issueId: one.id, lane: "todo" }); // the synced placement wins
  expect(await laneHistory(one.id)).not.toContainEqual(["todo", "done"]);
  // A hidden project lane cannot receive the issue.
  expect((await request(`projects/${alpha.slug}/board`, "PATCH", { lanes: ["todo", "done"] })).status).toBe(200);
  let current = await getBoard(board.id);
  const hidden = await patch(current, { cards: move(current, [two.id], "in_progress") });
  expect(hidden.projectMoves).toEqual([{ issueId: two.id, lane: "in_progress", projectId: alpha.id, projectLane: "in_progress", result: "skipped", reason: "laneUnavailable" }]);
  // Archived projects stay readable but unchanged; the board move itself succeeds.
  const { project: latest } = (await request(`projects/${alpha.slug}`)).data;
  expect((await request(`projects/${alpha.slug}`, "PATCH", { archived: true, expectedRevision: latest.revision })).status).toBe(200);
  current = await getBoard(board.id);
  const archived = await patch(current, { cards: move(current, [one.id], "done") });
  expect(archived.projectMoves).toEqual([{ issueId: one.id, lane: "done", projectId: alpha.id, projectLane: "done", result: "skipped", reason: "archived" }]);
  expect(await placements(alpha)).toEqual({ [one.id]: "todo", [two.id]: "todo" });
});

test("lanes receiving several lanes of one project are special: no mirror, project-move triggers allowed", async () => {
  const alpha = await project("alpha");
  const card = await issue(alpha, "Special", "done");
  const triggers: Record<string, BoardLaneAction[]> = { todo: [{ type: "moveToProject", lane: "in_progress" }] };
  const board = await createBoard({ projectSync: source(alpha, { todo: "todo", in_progress: "todo" }), laneTriggers: triggers, cards: [{ issueId: card.id, lane: "done" }] });
  expect(board.laneTriggers).toEqual(triggers);
  const saved = await patch(board, { cards: move(board, [card.id], "todo") });
  expect(saved.projectMoves).toEqual([]);
  expect(await placements(alpha)).toEqual({ [card.id]: "in_progress" });
  expect(saved.board.cards).toEqual([{ issueId: card.id, lane: "todo" }]);
});

test("mirrored lanes reject explicit project-move actions and supersede inherited and stored ones", async () => {
  const alpha = await project("alpha");
  const card = await issue(alpha, "Card", "todo");
  const sync = source(alpha, { todo: "todo", in_progress: "in_progress", done: "done" });
  const toDone: BoardLaneAction = { type: "moveToProject", lane: "done" };
  const related = (scope: "current" | "project" | "both"): BoardLaneAction => ({ type: "moveRelated", relation: "children", transitive: false, scope });
  for (const laneTriggers of [{ todo: [toDone] }, { done: [{ type: "close" }, related("project")] }, { in_progress: [related("both")] }]) {
    const rejected = await request("workspace-boards", "POST", { name: "Rejected", projectSync: sync, laneTriggers });
    expect(rejected.status).toBe(400);
    expect(rejected.data.error).toContain("mirrors project-board lanes");
  }
  // Saving only a new mapping supersedes the project moves the lanes inherited.
  let board = await createBoard({ laneTriggers: { todo: [{ type: "close" }], in_progress: [related("both")], done: [toDone] } });
  ({ board } = await patch(board, { projectSync: source(alpha, { in_progress: "in_progress", done: "done" }) }));
  expect(board.laneTriggers).toEqual({ todo: [{ type: "close" }], in_progress: [related("current")] });
  expect((await request(`views/${board.id}/board`, "PATCH", { revision: board.revision, laneTriggers: { done: [toDone] } })).status).toBe(400);
  ({ board } = await patch(board, { laneTriggers: { todo: [toDone], done: [related("current")] } })); // todo is not mirrored here
  expect(board.laneTriggers).toEqual({ todo: [toDone], done: [related("current")] });
  // Configuration stored before this policy reads (and therefore runs) superseded.
  const stored = await createBoard({ projectSync: sync, cards: [] });
  const row = app.db.query("SELECT config FROM views WHERE id=?").get(stored.id) as { config: string };
  app.db.query("UPDATE views SET config=? WHERE id=?").run(JSON.stringify({ ...JSON.parse(row.config), laneTriggers: { in_progress: [toDone] } }), stored.id);
  const legacy = await getBoard(stored.id);
  expect(legacy.laneTriggers).toEqual({});
  const saved = await patch(legacy, { cards: move(legacy, [card.id], "in_progress") });
  expect(saved.projectMoves.map((item) => [item.projectLane, item.result])).toEqual([["in_progress", "moved"]]);
  expect(await placements(alpha)).toEqual({ [card.id]: "in_progress" });
  expect(JSON.parse((app.db.query("SELECT config FROM views WHERE id=?").get(stored.id) as { config: string }).config).laneTriggers).toEqual({});
});

test("related issues moved into a mirrored lane follow too, and project-board triggers never run", async () => {
  const alpha = await project("alpha");
  expect((await request(`projects/${alpha.slug}/board`, "PATCH", { lanes: ["todo", "in_progress", "done"], laneTriggers: { done: [{ type: "close" }] } })).status).toBe(200);
  const child = await issue(alpha, "Child", "todo"), parent = (await request("issues", "POST", { body: `# Parent\nDepends on !${child.number}`, projectId: alpha.id, lane: "todo" })).data.issue;
  const board = await createBoard({ projectSync: source(alpha, { todo: "todo", done: "done" }),
    laneTriggers: { done: [{ type: "moveRelated", relation: "children", transitive: true, scope: "current" }] } });
  const saved = await patch(board, { cards: move(board, [parent.id], "done") });
  expect(saved.projectMoves.map((item) => [item.issueId, item.result, item.projectLane])).toEqual([[parent.id, "moved", "done"], [child.id, "moved", "done"]]);
  expect(lanes(saved.board.cards)).toEqual({ [parent.id]: "done", [child.id]: "done" });
  expect(await placements(alpha)).toEqual({ [parent.id]: "done", [child.id]: "done" });
  for (const id of [parent.id, child.id]) expect((await request(`issues/${id}`)).data.issue.state).toBe("open");
});
