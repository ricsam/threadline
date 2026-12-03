import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app";
import { run } from "./index";
import { CliError } from "./core";

// Local-only end-to-end coverage: the real CLI over HTTP against a temporary server.
// Each test owns exactly its mkdtemp directory and server.
let directory: string, app: ReturnType<typeof createApp>, server: ReturnType<typeof Bun.serve>;
let owner: string, key: string, readKey: string, host: string;
const timestamp = "2026-01-01T00:00:00.000Z";
const saved = { ...process.env };
function token(userId: string, write = true) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "CLI test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
/** Run one CLI command, returning stdout and the exit code it would use. */
async function cli(argv: string[], bearer = key) {
  const lines: string[] = [];
  const log = console.log;
  Object.assign(process.env, { THREADLINE_HOST: host, THREADLINE_TOKEN: bearer, THREADLINE_WORKSPACE: "team", THREADLINE_CONFIG_DIR: join(directory, "config") });
  console.log = (...items: unknown[]) => { lines.push(items.join(" ")); };
  try {
    await run(argv);
    return { code: 0, stdout: lines.join("\n"), error: "" };
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return { code: error.code, stdout: lines.join("\n"), error: error.message };
  } finally { console.log = log; }
}
async function json(argv: string[], bearer = key) {
  const result = await cli([...argv, "--json"], bearer);
  if (result.code) throw new Error(`${argv.join(" ")}: ${result.error}`);
  return JSON.parse(result.stdout);
}
async function issue(body: string, extra: Record<string, unknown> = {}) {
  const response = await app.request("/api/projects/alpha/issues", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Workspace-Slug": "team" }, body: JSON.stringify({ body, ...extra }) });
  expect(response.status).toBe(200);
  return (await response.json()).issue as { id: string; number: number; updatedAt: string };
}
beforeAll(() => { process.env = { ...saved }; });
afterAll(() => { process.env = saved; });
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "threadline-cli-views-"));
  app = createApp({ dataDir: join(directory, "data"), baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 29).toString("base64"), migrationWorkspaceSlug: "team", migrationWorkspaceName: "Team", pluginDefinitions: [] });
  owner = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Owner','owner@example.test','member',?)").run(owner, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewScope,viewPermission) VALUES ('default',?,'member','full','all','write')").run(owner);
  key = token(owner); readKey = token(owner, false);
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,'alpha','Alpha','',?,'default',?,?)").run(randomUUID(), timestamp, owner, owner);
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request, bun) => app.fetch(request, { remoteAddress: bun.requestIP(request)?.address }) });
  host = `http://127.0.0.1:${server.port}`;
});
afterEach(async () => {
  server?.stop(true);
  if (app) { await app.plugins.close(); app.db.close(); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

test("view, canvas and table commands manage views with the MCP receipts", async () => {
  const child = await issue("# Child"), parent = await issue(`# Parent #focus\nDepends on !${child.number}`);
  const created = await json(["view", "create", "--name", "Plan", "--kind", "canvas"]);
  expect(created.view).toMatchObject({ name: "Plan", kind: "canvas", visibility: "private", revision: 0, url: `${host}/w/team/views/${created.view.id}` });
  const added = await json(["canvas", "add", created.view.url, `!${parent.number}`]);
  expect(added).toMatchObject({ changed: true, revision: 1, rootCount: 1, issueCount: 2 });
  expect(added.cardsAdded.map((card: { number: number }) => card.number)).toEqual([parent.number, child.number]);
  const shown = await cli(["canvas", "view", created.view.id]);
  expect(shown.stdout).toContain(`yes   !${parent.number}`);
  expect(shown.stdout).toContain(`!${child.number}`);
  expect((await json(["canvas", "remove", created.view.id, String(parent.number), "999"])).notOnCanvas).toEqual([{ number: 999 }]);
  const table = await json(["view", "create", "--name", "Focus", "--kind", "table", "--search", "parent"]);
  const filters = join(directory, "filters.json");
  writeFileSync(filters, JSON.stringify([{ field: "labels", value: "focus" }, { field: "project", value: "alpha" }]));
  const filtered = await json(["view", "filter", table.view.id, "--filters-file", filters, "--revision", "1"]);
  expect(filtered.filters.conditions.map((condition: { value: string }) => condition.value)).toEqual(["label:focus", expect.stringMatching(/^[0-9a-f-]{36}$/)]);
  const rows = await cli(["table", "view", table.view.id]);
  expect(rows.stdout).toContain(`Focus (table, private, write) revision 2: 1 matching issue(s)`);
  expect(rows.stdout).toContain(`!${parent.number}`);
  expect((await cli(["view", "filter", table.view.id, "--search", "x", "--revision", "1"])).error).toContain("changed after revision 1");
  const edited = await json(["view", "edit", table.view.id, "--name", "Focus work", "--visibility", "workspace"]);
  expect(edited.view).toMatchObject({ name: "Focus work", visibility: "workspace", revision: 3 });
  const list = await cli(["view", "list", "--kind", "table"]);
  expect(list.stdout).toMatch(/ID\s+KIND\s+VISIBILITY\s+ACCESS\s+REVISION\s+NAME/);
  expect(list.stdout).toContain("Focus work");
  expect((await json(["view", "list"])).views).toHaveLength(2);
  const deleted = await cli(["view", "delete", table.view.id]);
  expect(deleted).toMatchObject({ code: 0, stdout: `Deleted table view "Focus work". Issues and project boards are unchanged.` });
  expect((await cli(["table", "view", table.view.id])).code).toBe(1);
});

test("board commands add, move and configure lanes, triggers and project sync", async () => {
  const a = await issue("# Alpha todo", { lane: "todo" }), b = await issue("# Alpha done", { lane: "done" }), manual = await issue("# Manual");
  const boardView = (await json(["view", "create", "--name", "Sprint", "--kind", "board"])).view;
  const id = boardView.id;
  const added = await cli(["board", "add", id, String(manual.number), "--lane", "in-progress"]);
  expect(added.stdout).toContain(`Added !${manual.number} to in-progress on "Sprint" (revision 2).`);
  const lanes = await json(["board", "lanes", id, "--create", "review", "--move", "review=2", "--rename", "todo=backlog", "--collapse", "review", "--hide", "done"]);
  expect(lanes.operations.map((item: { op: string }) => item.op)).toEqual(["create", "move", "rename", "collapse", "hide"]);
  expect(lanes.lanes.map((lane: { label: string; hidden: boolean; collapsed: boolean }) => [lane.label, lane.hidden, lane.collapsed]))
    .toEqual([["backlog", false, false], ["review", false, true], ["in-progress", false, false], ["done", true, false]]);
  const actions = join(directory, "actions.json");
  writeFileSync(actions, JSON.stringify({ review: [{ type: "addTags", tags: ["review"] }] }));
  const triggers = await cli(["board", "triggers", id, "--file", actions]);
  expect(triggers.stdout).toContain("review [custom_");
  expect(triggers.stdout).toContain("addTags #review (was: none)");
  const moved = await json(["board", "move", id, String(manual.number), "--lane", "review"]);
  expect(moved.triggered).toHaveLength(1);
  expect((await json(["board", "add", id, String(a.number), "--lane", "backlog"])).added).toHaveLength(1);
  const top = await json(["board", "move", id, `${host}/w/team/issues/${a.number}`, "--lane", "review", "--before", String(manual.number)]);
  expect(top.moved.map((card: { number: number }) => card.number)).toEqual([a.number]);
  // Sync pulls the project down; lanes it maps 1:1 mirror board moves back up.
  const sync = await json(["board", "sync", id, "--add", "alpha:done=done,todo=backlog"]);
  expect(sync.projectSync[0].mappings.map((mapping: { from: { value: string }; to: { label: string } }) => [mapping.from.value, mapping.to.label])).toEqual([["done", "done"], ["todo", "backlog"]]);
  expect(sync.mirroredLanes.map((lane: { label: string; mirrors: { project: { slug: string }; lane: { value: string } }[] }) =>
    [lane.label, lane.mirrors.map((mirror) => `${mirror.project.slug}:${mirror.lane.value}`)])).toEqual([["backlog", ["alpha:todo"]], ["done", ["alpha:done"]]]);
  expect(sync.triggersChanged).toEqual([]);
  expect(sync.cardsAdded.map((card: { number: number }) => card.number)).toEqual([b.number]);
  const view = await cli(["board", "view", id]);
  expect(view.stdout).toContain(`review [custom_`);
  expect(view.stdout).toContain("backlog [todo] 1 card(s); mirrors alpha: todo; actions: none");
  expect(view.stdout).toContain(`Syncs from Alpha (alpha): done -> done, todo -> backlog`);
  expect(view.stdout).toMatch(new RegExp(`^ {2}!${a.number}\\s+open\\s+todo\\s+-\\s+0\\s+0\\s+now\\s+Alpha todo$`, "m"));
  const mirrored = await cli(["board", "move", id, String(a.number), "--lane", "done"]);
  expect(mirrored.stdout).toContain(`Also moved on project boards: !${a.number} (alpha: done)`);
  writeFileSync(actions, JSON.stringify({ done: [{ type: "moveToProject", lane: "done" }] }));
  expect(await cli(["board", "triggers", id, "--file", actions])).toMatchObject({ code: 2, error: expect.stringContaining("mirrors project-board lanes") });
  expect((await cli(["board", "sync", id, "--unmap", "alpha:done", "--no-reverse-triggers"])).code).toBe(2);
  const unmapped = await json(["board", "sync", id, "--unmap", "alpha:done"]);
  // a keeps the manual placement its move created; only the synced-only card leaves.
  expect(unmapped.cardsRemoved.map((card: { number: number }) => card.number)).toEqual([b.number]);
  expect(unmapped.mirroredLanes.map((lane: { label: string }) => lane.label)).toEqual(["backlog"]);
  // Only the manual card still in review is relocated.
  const deleted = await json(["board", "lanes", id, "--delete", "review"]);
  expect(deleted.relocated.map((card: { number: number; lane: { label: string } }) => [card.number, card.lane.label])).toEqual([[manual.number, "backlog"]]);
  expect((await json(["board", "remove", id, String(manual.number), "77"])).notOnBoard).toEqual([{ number: 77 }]);
  expect((await json(["board", "triggers", id, "--clear", "done"])).lanes[0]).toMatchObject({ value: "done", actions: [] });
  expect((await json(["board", "sync", id, "--disable"])).projectSync).toEqual([]);
});

test("usage, access and conflict failures use the documented exit codes without writing", async () => {
  const boardView = (await json(["view", "create", "--name", "Guarded", "--kind", "board"])).view;
  const target = await issue("# Target");
  for (const argv of [
    ["board", "add", boardView.id], ["board", "move", boardView.id, "1"], ["board", "lanes", boardView.id],
    ["board", "lanes", boardView.id, "--rename", "todo"], ["board", "lanes", boardView.id, "--move", "todo=first"],
    ["board", "sync", boardView.id, "--map", "alpha"], ["board", "triggers", boardView.id], ["view", "create", "--name", "No kind"],
    ["view", "edit", boardView.id], ["view", "list", "--kind", "list"], ["table", "view", boardView.id, "--limit", "500"],
    ["board", "view", "../etc"], ["board", "add", `https://elsewhere.example/w/team/views/${boardView.id}`, "1"],
    ["board", "add", `${host}/w/other/views/${boardView.id}`, "1"], ["board", "lanes", boardView.id, "--create", "Not Valid"],
    ["board", "lanes", boardView.id, "--delete", "nowhere"],
  ]) {
    const result = await cli(argv);
    expect({ argv, code: result.code }).toEqual({ argv, code: 2 });
  }
  const invalid = join(directory, "invalid.json");
  writeFileSync(invalid, JSON.stringify({ done: [{ type: "addTags", tags: ["#bad"] }] }));
  expect(await cli(["board", "triggers", boardView.id, "--file", invalid])).toMatchObject({ code: 2, error: expect.stringContaining("tags must list") });
  expect(await cli(["board", "add", boardView.id, String(target.number)], readKey)).toMatchObject({ code: 4 });
  expect(await cli(["board", "add", boardView.id, "999"])).toMatchObject({ code: 1, error: "Issue !999 not found or not readable" });
  expect(await cli(["view", "delete", boardView.id, "--revision", "0"])).toMatchObject({ code: 1, error: expect.stringContaining("changed after revision 0") });
  const state = await json(["board", "view", boardView.id]);
  expect(state.revision).toBe(1);
  expect(state.lanes.every((lane: { cardCount: number }) => lane.cardCount === 0)).toBe(true);
});

test("table, board and canvas rows are complete issue objects; boards sort by rank and canvases lay out cards", async () => {
  const low = await issue("# Low"), high = await issue("# High\n\n#hot"), mid = await issue(`# Mid\nDepends on !${low.number}`);
  for (const [target, delta] of [[high, 5], [mid, 2]] as const) {
    const response = await app.request(`/api/issues/${target.id}/vote`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Workspace-Slug": "team" }, body: JSON.stringify({ delta }) });
    expect(response.status).toBe(200);
  }
  const table = (await json(["view", "create", "--name", "Everything", "--kind", "table"])).view;
  const rows = (await json(["table", "view", table.id])).issues;
  // The 0.4.0 row fields are kept, next to every field of the issue object.
  expect(rows.find((row: { number: number }) => row.number === high.number)).toMatchObject({ id: high.id, number: high.number, title: "High", state: "open", url: `${host}/w/team/issues/${high.number}`,
    labels: ["hot"], boardLane: null, rank: 5, updatedAt: expect.any(String), projectId: expect.any(String), author: { id: owner, name: "Owner" }, project: { slug: "alpha" }, commentCount: 0, dependencies: [] });
  expect((await cli(["table", "view", table.id, "--no-headers"])).stdout).toMatch(new RegExp(`^!${high.number}\\s+open\\s+-\\s+-\\s+5\\s+0\\s+now\\s+High$`, "m"));

  const board = (await json(["view", "create", "--name", "Ranked", "--kind", "board"])).view;
  await cli(["board", "add", board.id, String(low.number), String(high.number), String(mid.number)]);
  const sorted = await json(["board", "sort", board.id, "todo"]);
  expect(sorted).toMatchObject({ changed: true, lane: { value: "todo", label: "todo" } });
  expect(sorted.cards.map((card: { number: number; rank: number }) => [card.number, card.rank])).toEqual([[high.number, 5], [mid.number, 2], [low.number, 0]]);
  expect((await cli(["board", "sort", board.id, "todo"])).stdout).toMatch(/^todo on "Ranked" is already sorted by rank\./);
  const cards = (await json(["board", "view", board.id])).lanes[0].cards;
  expect(cards[1]).toMatchObject({ number: mid.number, rank: 2, dependencies: [{ number: low.number, state: "open" }], author: { name: "Owner" } });
  expect(await cli(["board", "sort", board.id, "nowhere"])).toMatchObject({ code: 2 });

  const canvas = (await json(["view", "create", "--name", "Map", "--kind", "canvas"])).view;
  await cli(["canvas", "add", canvas.id, String(mid.number)]);
  const placed = await json(["canvas", "place", canvas.id, `${mid.number}=0,0`, `!${low.number}=-320.5,120`, "999=1,1"]);
  expect(placed.placed.map((item: { number: number; position: object }) => [item.number, item.position])).toEqual([[mid.number, { x: 0, y: 0 }], [low.number, { x: -320.5, y: 120 }]]);
  expect(placed.notOnCanvas).toEqual([{ number: 999 }]);
  const sides = await json(["canvas", "sides", canvas.id, String(mid.number), "--top", "blocks", "--left", "none"]);
  expect(sides.sides[0].sides).toEqual({ top: "dependents", right: "dependencies" });
  const shown = await json(["canvas", "view", canvas.id]);
  expect(shown.issues.map((item: { number: number; root: boolean; position: object | null; author: { name: string } }) => [item.number, item.root, item.position, item.author.name]))
    .toEqual([[mid.number, true, { x: 0, y: 0 }, "Owner"], [low.number, false, { x: -320.5, y: 120 }, "Owner"]]);
  expect((await json(["canvas", "sides", canvas.id, String(mid.number), "--reset"])).sides[0].sides).toEqual({ right: "dependencies", left: "dependents" });
  for (const argv of [["canvas", "place", canvas.id, "12"], ["canvas", "place", canvas.id, "12=1"], ["canvas", "sides", canvas.id, "12"], ["canvas", "sides", canvas.id, "12", "--top", "up"],
    ["canvas", "sides", canvas.id, "12", "--reset", "--top", "none"]])
    expect(await cli(argv)).toMatchObject({ code: 2 });
});
