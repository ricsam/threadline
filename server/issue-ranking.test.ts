import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { contentRevision } from "./content-revision";

// Local-only regression coverage: each test owns exactly its mkdtemp directory.
type Account = { id: string; cookie: string };
type Issue = { id: string; number: number; rank: number; updatedAt: string; state: string };
type Board = { lanes: string[]; cards: { issueId: string; lane: string }[] };
type Access = "full" | "read" | "create-issue" | "read+create-issue";
let directory: string, app: ReturnType<typeof createApp>;
let admin: Account, member: Account, reader: Account;
const project = { id: randomUUID(), slug: "alpha" };
const timestamp = "2026-01-01T00:00:00.000Z";

function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), userId, Date.now() + 60000);
  return `session=${token}`;
}
function account(name: string, role: "admin" | "member", access: Access): Account {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@test.invalid`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,?,?)").run(id, role, access);
  return { id, cookie: session(id) };
}
function apiKey(userId: string, write: boolean) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function request(path: string, method = "GET", body?: unknown, auth: Account = admin) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: auth.cookie, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
async function create(body: string, extra: Record<string, unknown> = {}, auth: Account = admin) {
  const result = await request(`projects/${project.slug}/issues`, "POST", { body, ...extra }, auth);
  expect(result.status).toBe(200);
  return result.data.issue as Issue;
}
const vote = (id: string, delta: unknown, auth: Account = admin) => request(`issues/${id}/vote`, "POST", { delta }, auth);
const sortLane = (lane: string, auth: Account = admin, body: unknown = { by: "rank" }) => request(`projects/${project.slug}/board/lanes/${lane}/sort`, "POST", body, auth);
const rank = (id: string) => (app.db.query("SELECT rank FROM issues WHERE id=?").get(id) as { rank: number }).rank;
const setRank = (id: string, value: number) => app.db.query("UPDATE issues SET rank=? WHERE id=?").run(value, id);
const laneOrder = (lane: string) => (app.db.query("SELECT CAST(b.issueId AS TEXT) AS id FROM board_issues b JOIN issues i ON i.id=b.issueId WHERE b.projectId=? AND b.lane=? ORDER BY b.position,i.number")
  .all(project.id, lane) as { id: string }[]).map((row) => row.id);
const count = (sql: string, ...params: string[]) => (app.db.query(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params) as { n: number }).n;
const orderHistory = (id: string) => count("issue_history WHERE issueId=? AND instr(changes,'\"field\":\"boardOrder\"')>0", id);

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-issue-ranking-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 29).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: [] });
  admin = account("Admin", "admin", "full");
  member = account("Member", "member", "full");
  reader = account("Reader", "member", "read");
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,?,'Alpha','',?,'default',?,?)").run(project.id, project.slug, timestamp, admin.id, admin.id);
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

test("migration 39 starts every existing issue at rank 0, changes nothing else and is idempotent", () => {
  const path = join(directory, "schema38.sqlite");
  let db = openDatabase(path, 38);
  db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES ('old','Old','old@test.invalid','member',?)").run(timestamp);
  db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId) VALUES (1,'Old','# Old','todo','normal','[]','old',?,?,'default')").run(timestamp, timestamp);
  const before = db.query("SELECT * FROM issues").all() as Record<string, unknown>[];
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT * FROM issues").all()).toEqual(before.map((row) => ({ ...row, rank: 0 })));
  expect(db.query("SELECT version FROM migrations WHERE version=39").get()).toEqual({ version: 39 });
  // Ranks are not content: derived-data caches stay valid when votes change them.
  const revision = contentRevision(db);
  db.query("UPDATE issues SET rank=rank-4").run();
  expect(contentRevision(db)).toBe(revision);
  db.close(); db = openDatabase(path);
  expect(db.query("SELECT rank FROM issues").get()).toEqual({ rank: -4 });
  expect(db.query("SELECT COUNT(*) AS count FROM migrations WHERE version=39").get()).toEqual({ count: 1 });
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  db.close();
});

test("votes start at 0, go negative, accumulate without limit and are not edits", async () => {
  const issue = await create("# Vote on me");
  expect(issue.rank).toBe(0);
  const history = count("issue_history WHERE issueId=?", issue.id);
  let result = await vote(issue.id, 1);
  expect(result.status).toBe(200);
  expect(result.data.issue).toMatchObject({ id: issue.id, rank: 1 });
  expect((await vote(issue.id, -3, member)).data.issue.rank).toBe(-2);
  for (let i = 0; i < 5; i++) await vote(issue.id, 1, member);
  expect(rank(issue.id)).toBe(3);
  // Quick concurrent votes all count.
  await Promise.all(Array.from({ length: 20 }, () => vote(issue.id, 1)));
  expect(rank(issue.id)).toBe(23);
  expect((await vote(issue.id, 100)).data.issue.rank).toBe(123);
  expect((await vote(issue.id, -100)).data.issue.rank).toBe(23);
  // No history, timestamp or notification churn, so edit guards stay valid.
  const detail = (await request(`issues/${issue.id}`)).data.issue as Issue;
  expect(detail).toMatchObject({ rank: 23, updatedAt: issue.updatedAt });
  expect(count("issue_history WHERE issueId=?", issue.id)).toBe(history);
  expect(count("notifications")).toBe(0);
  expect((await request(`issues/${issue.id}`, "PATCH", { body: "# Still editable", expectedUpdatedAt: issue.updatedAt })).status).toBe(200);
  // Every issue read reports the rank.
  expect(((await request(`projects/${project.slug}/issues`)).data.issues as Issue[]).find((item) => item.id === issue.id)?.rank).toBe(23);
  expect(((await request("issues")).data.issues as Issue[]).find((item) => item.id === issue.id)?.rank).toBe(23);
  expect((await request(`issues/by-number/${issue.number}`)).data.issue.rank).toBe(23);
});

test("malformed votes are rejected without changing the rank", async () => {
  const issue = await create("# Careful");
  for (const delta of [0, 101, -101, 1.5, "1", null]) expect((await vote(issue.id, delta)).status).toBe(400);
  expect((await request(`issues/${issue.id}/vote`, "POST", {})).status).toBe(400);
  expect((await request(`issues/${issue.id}/vote`, "POST", { delta: 1, direction: "up" })).status).toBe(400);
  expect((await vote("999999", 1)).status).toBe(404);
  expect((await vote("abc", 1)).status).toBe(404);
  expect(rank(issue.id)).toBe(0);
});

test("only people who may edit a published issue in an active project can vote on it", async () => {
  const reporter = account("Reporter", "member", "read+create-issue");
  const creator = account("Creator", "member", "create-issue");
  const issue = await create("# Admin's issue");
  // Read access alone never votes; Read + create issues edits only its own issues.
  expect((await vote(issue.id, 1, reader)).status).toBe(403);
  expect((await vote(issue.id, 1, reporter)).status).toBe(403);
  // Create issues cannot even read others' issues.
  expect((await vote(issue.id, 1, creator)).status).toBe(404);
  const own = await create("# Reporter's issue", {}, reporter);
  expect((await vote(own.id, 2, reporter)).data.issue.rank).toBe(2);
  const created = await create("# Creator's issue", {}, creator);
  expect((await vote(created.id, -1, creator)).data.issue.rank).toBe(-1);
  // Drafts are private to their author and must be published first.
  const draft = await create("# Draft", { state: "draft" });
  expect((await vote(draft.id, 1)).status).toBe(409);
  expect((await vote(draft.id, 1, member)).status).toBe(404);
  // API keys need the write scope.
  for (const [write, status] of [[false, 403], [true, 200]] as const) {
    const response = await app.request(`/api/issues/${issue.id}/vote`, { method: "POST", headers: { Authorization: `Bearer ${apiKey(member.id, write)}`, "Content-Type": "application/json", "X-Workspace-Slug": "test" }, body: JSON.stringify({ delta: 1 }) });
    expect(response.status).toBe(status);
  }
  // Archived projects are read-only, votes included.
  app.db.query("UPDATE projects SET archivedAt=?,archivedById=? WHERE id=?").run(timestamp, admin.id, project.id);
  expect((await vote(issue.id, 1)).status).toBe(409);
  expect(rank(issue.id)).toBe(1);
  expect(rank(draft.id)).toBe(0);
});

test("sorting a lane puts the highest rank first, keeps equal ranks in order and leaves other lanes alone", async () => {
  const todo: Issue[] = [];
  for (const [title, value] of [["A", 0], ["B", 5], ["C", -1], ["D", 5], ["E", 2]] as const) {
    const issue = await create(`# ${title}`, { lane: "todo" });
    setRank(issue.id, value);
    todo.push(issue);
  }
  const progress = [await create("# Low", { lane: "in_progress" }), await create("# High", { lane: "in_progress" })];
  setRank(progress[1]!.id, 50);
  // Placing each card on the board recorded its first position.
  const recorded = (ids: string[]) => ids.map((id) => orderHistory(id));
  expect(recorded(todo.map((issue) => issue.id))).toEqual([1, 1, 1, 1, 1]);
  const result = await sortLane("todo");
  expect(result.status).toBe(200);
  const [A, B, C, D, E] = todo.map((issue) => issue.id) as [string, string, string, string, string];
  const expected = [B, D, E, A, C];
  expect((result.data.board as Board).cards.filter((card) => card.lane === "todo").map((card) => card.issueId)).toEqual(expected);
  expect(laneOrder("todo")).toEqual(expected);
  expect(laneOrder("in_progress")).toEqual(progress.map((issue) => issue.id));
  // Like a reorder, every moved card records its new board position.
  expect(recorded(expected)).toEqual([2, 2, 2, 2, 2]);
  // Sorting a sorted lane changes and records nothing.
  expect((await sortLane("todo", member)).status).toBe(200);
  expect(laneOrder("todo")).toEqual(expected);
  expect(recorded(expected)).toEqual([2, 2, 2, 2, 2]);
});

test("only cards whose place changes are recorded", async () => {
  const [x, y, z] = [await create("# X", { lane: "todo" }), await create("# Y", { lane: "todo" }), await create("# Z", { lane: "todo" })];
  setRank(x.id, 9); setRank(y.id, 1); setRank(z.id, 5);
  expect((await sortLane("todo")).status).toBe(200);
  expect(laneOrder("todo")).toEqual([x.id, z.id, y.id]);
  // One entry each from placing the card, plus one for each card that moved.
  expect([orderHistory(x.id), orderHistory(y.id), orderHistory(z.id)]).toEqual([1, 2, 2]);
});

test("cards hidden from the sorter keep their places, while readable cards they cannot move block the sort", async () => {
  const creator = account("Creator", "member", "create-issue");
  const reporter = account("Reporter", "member", "read+create-issue");
  const first = await create("# Admin first", { lane: "todo" });
  const low = await create("# Creator low", { lane: "todo" }, creator);
  const second = await create("# Admin second", { lane: "todo" });
  const middle = await create("# Creator middle", { lane: "todo" }, creator);
  const high = await create("# Creator high", { lane: "todo" }, creator);
  for (const [issue, value] of [[first, 1], [low, 1], [second, 9], [middle, 5], [high, 7]] as const) setRank(issue.id, value);
  // Create issues reads only its own issues: those are sorted within their own slots.
  expect((await sortLane("todo", creator)).data.board.cards.map((card: { issueId: string }) => card.issueId)).toEqual([high.id, middle.id, low.id]);
  expect(laneOrder("todo")).toEqual([first.id, high.id, second.id, middle.id, low.id]);
  // Readers of every card who cannot move them all are refused; nothing moves.
  const before = laneOrder("todo");
  for (const auth of [reporter, reader]) {
    const refused = await sortLane("todo", auth);
    expect(refused.status).toBe(403);
    expect(refused.data.error).toBe("Sorting a lane needs edit access to every issue in it");
  }
  expect(laneOrder("todo")).toEqual(before);
  expect((await sortLane("todo")).status).toBe(200);
  expect(laneOrder("todo")).toEqual([second.id, high.id, middle.id, first.id, low.id]);
});

test("lane sorting validates the project, lane and request", async () => {
  await create("# Card", { lane: "todo" });
  expect((await sortLane("todo", admin, { by: "number" })).status).toBe(400);
  expect((await sortLane("todo", admin, {})).status).toBe(400);
  expect((await sortLane("nope")).status).toBe(400);
  expect((await request(`projects/${project.slug}/board`, "PATCH", { lanes: ["todo", "done"] })).status).toBe(200);
  expect((await sortLane("in_progress")).status).toBe(400);
  expect((await request(`projects/missing/board/lanes/todo/sort`, "POST", { by: "rank" })).status).toBe(404);
  const response = await app.request(`/api/projects/${project.slug}/board/lanes/todo/sort`, { method: "POST", headers: { Authorization: `Bearer ${apiKey(member.id, false)}`, "Content-Type": "application/json", "X-Workspace-Slug": "test" }, body: JSON.stringify({ by: "rank" }) });
  expect(response.status).toBe(403);
  app.db.query("UPDATE projects SET archivedAt=?,archivedById=? WHERE id=?").run(timestamp, admin.id, project.id);
  expect((await sortLane("todo")).status).toBe(409);
});
