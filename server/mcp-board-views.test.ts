import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";

// Local-only regression coverage for the MCP table/board view tools; each test owns
// exactly its mkdtemp directory.
let directory: string;
let app: ReturnType<typeof createApp>;
let owner: string, other: string, reader: string;
let key: string, otherKey: string, readKey: string, readerKey: string;
let project: { id: string; slug: string };
const timestamp = "2026-01-01T00:00:00.000Z";
function user(name: string) {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@example.test`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(id);
  return id;
}
function token(userId: string, write = true) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
async function rpc(name: string, args: Record<string, unknown>, bearer = key) {
  const response = await app.request("/mcp", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { workspace: "test-workspace", ...args } } }) });
  return { status: response.status, envelope: await response.json() };
}
async function call(name: string, args: Record<string, unknown>, bearer = key) {
  const { status, envelope } = await rpc(name, args, bearer);
  expect(status).toBe(200);
  if (envelope.error || envelope.result?.isError) throw new Error(JSON.stringify(envelope));
  return JSON.parse(envelope.result.content[0].text);
}
async function denied(name: string, args: Record<string, unknown>, bearer = key) {
  const { envelope } = await rpc(name, args, bearer);
  expect(!!envelope.error || envelope.result?.isError === true).toBe(true);
  return JSON.stringify(envelope);
}
async function create(body: string, extra: Record<string, unknown> = {}, bearer = key) {
  return (await call("issue_create", { project: project.slug, body, ...extra }, bearer)).issue;
}
const fresh = async (id: string) => (await call("issue_get", { issueId: id })).issue;
async function view(name: string, kind = "board", extra: Record<string, unknown> = {}, bearer = key) {
  return (await call("view_create", { name, kind, ...extra }, bearer)).view as { id: string; revision: number; url: string };
}
const board = (viewId: string, bearer = key, extra: Record<string, unknown> = {}) => call("board_view_get", { viewId, ...extra }, bearer);
type Card = { id: string; number: number };
type Lane = { value: string; label: string; cards: Card[]; actions: unknown[]; hidden: boolean; collapsed: boolean; cardCount: number };
const layout = (state: { lanes: Lane[] }) => Object.fromEntries(state.lanes.map((lane) => [lane.label, lane.cards.map((card) => card.number)]));
const projectBoard = async (slug = project.slug) => (await call("project_board_get", { project: slug })).board as { cards: { issueId: string; lane: string }[] };
const grant = (userId: string, permission: "read" | "write", viewIds: string[]) => app.db
  .query("UPDATE workspace_members SET viewScope='selected',viewPermission=?,viewIds=? WHERE userId=?").run(permission, JSON.stringify(viewIds), userId);
const allowSharing = () => app.db.query("UPDATE workspace_members SET viewScope='all',viewPermission='write' WHERE userId=?").run(owner);

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-mcp-board-views-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 23).toString("base64"), migrationWorkspaceSlug: "test-workspace", migrationWorkspaceName: "Test workspace", pluginDefinitions: [] });
  owner = user("Owner"); other = user("Other"); reader = user("Reader");
  key = token(owner); otherKey = token(other); readKey = token(owner, false); readerKey = token(reader);
  project = { id: randomUUID(), slug: "local-project" };
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId) VALUES (?,?,'Local project','',?,'default',?)").run(project.id, project.slug, timestamp, owner);
  app.db.query("UPDATE workspace_members SET defaultAccess='read' WHERE userId=?").run(reader);
});
afterEach(async () => {
  if (app) { await app.plugins.close(); app.db.close(); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("MCP view management", () => {
  test("views are created, renamed, shared and deleted with revision guards and management rights", async () => {
    const table = await view("Focus", "table", { filters: { conditions: [{ field: "labels", value: "focus" }] }, search: "launch" });
    expect(table).toMatchObject({ name: "Focus", kind: "table", visibility: "private", access: "write", canManage: true, revision: 1 });
    const read = await call("table_view_get", { viewId: table.id }, readKey);
    expect(read.filters).toEqual({ conjunction: "and", conditions: [{ id: "filter-1", field: "labels", operator: "is", value: "label:focus" }] });
    expect(read.search).toBe("launch");
    expect(await denied("view_update", { viewId: table.id, name: "Stale", expectedRevision: 0 })).toContain("changed after revision 0");
    const renamed = (await call("view_update", { viewId: table.id, name: "Focus work", expectedRevision: 1 })).view;
    expect(renamed).toMatchObject({ name: "Focus work", revision: 2 });
    expect(await denied("view_update", { viewId: table.id, visibility: "workspace", expectedRevision: 2 })).toContain("Shared view creation permission required");
    expect(await denied("view_create", { name: "Shared", kind: "board", visibility: "workspace" })).toContain("Shared view creation permission required");
    expect(await denied("view_create", { name: "Canvas", kind: "canvas", search: "x" })).toContain("Canvases have no filters");
    expect((await call("view_list", {})).canCreateShared).toBe(false);
    allowSharing();
    expect((await call("view_list", {})).canCreateShared).toBe(true);
    const shared = (await call("view_update", { viewId: table.id, visibility: "workspace", expectedRevision: 2 })).view;
    expect(shared).toMatchObject({ visibility: "workspace", revision: 3 });
    grant(other, "write", [table.id]);
    expect((await call("view_list", {}, otherKey)).views.map((v: { id: string; access: string; canManage: boolean }) => [v.id, v.access, v.canManage])).toEqual([[table.id, "write", false]]);
    expect(await denied("view_update", { viewId: table.id, name: "Mine", expectedRevision: 3 }, otherKey)).toContain("View management permission required");
    expect(await denied("view_delete", { viewId: table.id, expectedRevision: 3 }, otherKey)).toContain("View management permission required");
    await denied("view_delete", { viewId: table.id, expectedRevision: 3 }, readKey);
    expect(await denied("view_delete", { viewId: table.id, expectedRevision: 2 })).toContain("changed after revision 2");
    expect(await call("view_delete", { viewId: table.id, expectedRevision: 3 })).toEqual({ deleted: { id: table.id, name: "Focus work", kind: "table", visibility: "workspace", revision: 3 } });
    expect((await call("view_list", {})).views).toEqual([]);
    expect(await denied("table_view_get", { viewId: table.id })).toContain("404");
  });

  test("table_view_get applies the browser table query and view_set_filters replaces it", async () => {
    const focus = await create("# Focus open #focus"), closed = await create("# Focus closed #focus");
    await call("issue_close", { issueId: closed.id });
    const otherTag = await create("# Unrelated #other", { lane: "todo" });
    const draft = await create("# My draft #focus", { state: "draft" });
    await create("# Someone else's draft #focus", { state: "draft" }, otherKey);
    const table = await view("Focus", "table", { filters: { conditions: [{ field: "labels", value: "#focus" }] } });
    const rows = (result: { issues: { number: number }[] }) => result.issues.map((issue) => issue.number);
    let read = await call("table_view_get", { viewId: table.id }, readKey);
    expect(rows(read)).toEqual([focus.number, closed.number, draft.number]);
    expect(read.issues[0]).toEqual({ id: focus.id, number: focus.number, title: "Focus open #focus", state: "open", url: focus.url, projectId: project.id, labels: ["focus"], boardLane: null, rank: 0, updatedAt: focus.updatedAt });
    expect(read).toMatchObject({ total: 3, offset: 0, limit: 50, nextOffset: null, revision: 1 });
    expect(await call("table_view_get", { viewId: table.id, limit: 1, offset: 1 })).toMatchObject({ total: 3, nextOffset: 2, issues: [{ number: closed.number }] });
    // Stale revisions never replace someone else's filters; omitted search/filters are kept.
    expect(await denied("view_set_filters", { viewId: table.id, search: "x", expectedRevision: 0 })).toContain("changed after revision 0");
    const saved = await call("view_set_filters", { viewId: table.id, expectedRevision: 1, filters: { conjunction: "and", conditions: [
      { field: "state", value: "open" }, { field: "project", operator: "isOneOf", values: [project.slug, "none"] },
    ] } });
    expect(saved.filters.conditions.map((condition: { id: string; values?: string[] }) => [condition.id, condition.values])).toEqual([["filter-1", undefined], ["filter-2", [project.id, "none"]]]);
    expect(saved).toMatchObject({ revision: 2, search: "" });
    expect(rows(await call("table_view_get", { viewId: table.id }))).toEqual([focus.number, otherTag.number]);
    // Search covers tags; the lane filter uses the composite project placement value.
    await call("view_set_filters", { viewId: table.id, expectedRevision: 2, search: "other" });
    expect(rows(await call("table_view_get", { viewId: table.id }))).toEqual([otherTag.number]);
    const lane = await call("view_set_filters", { viewId: table.id, expectedRevision: 3, search: "",
      filters: { conditions: [{ field: "lane", value: JSON.stringify([project.id, "todo"]) }] } });
    const laneRows = await call("table_view_get", { viewId: table.id });
    expect(rows(laneRows)).toEqual([otherTag.number]);
    expect(laneRows.issues[0].boardLane).toEqual({ value: "todo", label: "todo", hidden: false });
    expect(lane.revision).toBe(4);
    for (const filters of [{ conditions: [{ field: "project", value: "missing-project" }] }, { conditions: [{ field: "state", value: "pending" }] }])
      await denied("view_set_filters", { viewId: table.id, expectedRevision: 4, filters });
    expect(await denied("view_set_filters", { viewId: table.id, expectedRevision: 4 })).toContain("Supply filters and/or search");
    allowSharing();
    const shared = await view("Shared", "table", { visibility: "workspace" });
    grant(reader, "read", [shared.id]);
    expect((await call("table_view_get", { viewId: shared.id }, readerKey)).revision).toBe(1);
    expect(await denied("view_set_filters", { viewId: shared.id, search: "x", expectedRevision: 1 }, readerKey)).toContain("read-only");
    expect(await denied("view_set_filters", { viewId: (await view("Canvas", "canvas")).id, search: "x", expectedRevision: 0 })).toContain("Canvases have no filters");
    for (const issue of [focus, otherTag]) expect((await fresh(issue.id)).updatedAt).toBe(issue.updatedAt);
  });

  test("isNoneOf excludes every listed value and validates each project reference", async () => {
    await create("# Bug #bug"); await create("# UX #ux"); await create("# Both #bug #ux");
    const plain = await create("# Plain #docs");
    const rows = (result: { issues: { number: number }[] }) => result.issues.map((issue) => issue.number);
    const table = await view("Exclude", "table", { filters: { conditions: [{ field: "labels", operator: "isNoneOf", values: ["bug", "#ux"] }] } });
    const read = await call("table_view_get", { viewId: table.id });
    expect(read.filters.conditions).toEqual([{ id: "filter-1", field: "labels", operator: "isNoneOf", value: "", values: ["label:bug", "label:ux"] }]);
    expect(rows(read)).toEqual([plain.number]);
    // Excluded projects are validated like included ones, and slugs are stored as IDs.
    expect(await denied("view_set_filters", { viewId: table.id, expectedRevision: 1,
      filters: { conditions: [{ field: "project", operator: "isNoneOf", values: ["none", "missing-project"] }] } })).toContain("Project not found");
    // Free-text fields have no values to exclude from a list.
    await denied("view_set_filters", { viewId: table.id, expectedRevision: 1, filters: { conditions: [{ field: "title", operator: "isNoneOf", values: ["Bug"] }] } });
    const saved = await call("view_set_filters", { viewId: table.id, expectedRevision: 1,
      filters: { conditions: [{ field: "project", operator: "isNoneOf", values: ["none", project.slug] }] } });
    expect(saved.filters.conditions[0].values).toEqual(["none", project.id]);
    expect(rows(await call("table_view_get", { viewId: table.id }))).toEqual([]);
  });
});

describe("MCP board views", () => {
  test("cards are added, ordered, moved and removed like the browser board without touching issues", async () => {
    const a = await create("# A"), b = await create("# B"), c = await create("# C");
    const draft = await create("# My draft", { state: "draft" }), hidden = await create("# Hidden draft", { state: "draft" }, otherKey);
    const saved = await view("Plan");
    let state = await board(saved.id, readKey);
    expect(state.lanes.map((lane: Lane) => [lane.value, lane.label, lane.cardCount])).toEqual([["todo", "todo", 0], ["in_progress", "in-progress", 0], ["done", "done", 0]]);
    expect(state).toMatchObject({ revision: 1, availableLanes: [], projectSync: [], search: "" });
    const added = await call("board_view_add_issues", { viewId: saved.id, numbers: [a.number, b.number] });
    expect(added).toMatchObject({ changed: true, revision: 2, lane: { value: "todo", label: "todo" }, alreadyOnBoard: [], alsoAdded: [], triggered: [] });
    expect(added.added).toEqual([{ id: a.id, number: a.number, title: "A", state: "open", url: a.url, projectId: project.id, lane: { value: "todo", label: "todo" } },
      { id: b.id, number: b.number, title: "B", state: "open", url: b.url, projectId: project.id, lane: { value: "todo", label: "todo" } }]);
    const again = await call("board_view_add_issues", { viewId: saved.id, issueIds: [a.id, draft.id], numbers: [c.number], lane: "done" });
    expect(again.alreadyOnBoard.map((card: Card & { lane: { value: string } }) => [card.number, card.lane.value])).toEqual([[a.number, "todo"]]);
    expect(again.added.map((card: Card) => card.number)).toEqual([draft.number, c.number]);
    expect(await call("board_view_add_issues", { viewId: saved.id, numbers: [a.number] })).toMatchObject({ changed: false, revision: 3, added: [] });
    // Unreadable issues fail before any change, alongside valid ones.
    expect(await denied("board_view_add_issues", { viewId: saved.id, numbers: [b.number, hidden.number] })).toContain(`Issue !${hidden.number} not found or not readable`);
    expect(await denied("board_view_add_issues", { viewId: saved.id, numbers: [b.number], lane: "review" })).toContain("Unknown lane");
    const top = await call("board_view_move_issues", { viewId: saved.id, numbers: [b.number], lane: "todo", position: "top" });
    expect(top).toMatchObject({ changed: true, revision: 4, triggered: [], revertedBySync: [], notOnBoard: [] });
    expect(top.moved).toEqual([{ id: b.id, number: b.number, title: "B", state: "open", url: b.url, projectId: project.id, from: { value: "todo", label: "todo" } }]);
    expect(await call("board_view_move_issues", { viewId: saved.id, numbers: [b.number], lane: "todo", position: "top" })).toMatchObject({ changed: false, revision: 4 });
    const before = await call("board_view_move_issues", { viewId: saved.id, numbers: [a.number, 9999], lane: "done", beforeNumber: c.number });
    expect(before.notOnBoard).toEqual([{ number: 9999 }]);
    state = await board(saved.id);
    expect(layout(state)).toEqual({ todo: [b.number], "in-progress": [], done: [draft.number, a.number, c.number] });
    expect(await denied("board_view_move_issues", { viewId: saved.id, numbers: [b.number], lane: "todo", beforeNumber: c.number })).toContain(`Issue !${c.number} is not a card in the todo lane`);
    expect(await denied("board_view_move_issues", { viewId: saved.id, numbers: [b.number], lane: "todo", position: "top", beforeNumber: b.number })).toContain("not both");
    const removed = await call("board_view_remove_issues", { viewId: saved.id, numbers: [c.number, 9999], issueIds: [draft.id] });
    expect([removed.removed.map((card: Card) => card.number), removed.notOnBoard, removed.stillOnBoard]).toEqual([[draft.number, c.number], [{ number: 9999 }], []]);
    expect(layout(await board(saved.id, key, { lane: "done" }))).toEqual({ done: [a.number] });
    expect((await board(saved.id, key, { limit: 1, offset: 0 })).lanes.map((lane: Lane & { nextOffset: number | null }) => lane.nextOffset)).toEqual([null, null, null]);
    for (const issue of [a, b, c]) expect((await fresh(issue.id)).updatedAt).toBe(issue.updatedAt);
    expect(await projectBoard()).toEqual({ ...(await projectBoard()), cards: [] });
  });

  test("lane triggers run on entry with the mover's permissions and push placement up to project boards", async () => {
    const a = await create("# Ship me"), b = await create("# Related child"), parent = await create(`# Parent\nDepends on !${b.number}`);
    const saved = await view("Delivery");
    allowSharing();
    const shared = await view("Team", "board", { visibility: "workspace" });
    const set = await call("board_view_set_lane_triggers", { viewId: saved.id, lanes: [
      { lane: "done", actions: [{ type: "addTags", tags: ["shipped"] }, { type: "moveToProject", lane: "done" }] },
      { lane: "in-progress", actions: [{ type: "moveRelated", relation: "children", transitive: false, scope: "current" }] },
    ] });
    expect(set).toMatchObject({ changed: true, revision: 2 });
    expect(set.lanes).toEqual([
      { value: "done", label: "done", previous: [], actions: [{ type: "addTags", tags: ["shipped"] }, { type: "moveToProject", lane: "done" }] },
      { value: "in_progress", label: "in-progress", previous: [], actions: [{ type: "moveRelated", relation: "children", transitive: false, scope: "current" }] },
    ]);
    expect((await board(saved.id)).lanes.find((lane: Lane) => lane.value === "done").actions).toHaveLength(2);
    await call("board_view_add_issues", { viewId: saved.id, numbers: [a.number] });
    expect((await fresh(a.id)).updatedAt).toBe(a.updatedAt); // The first lane has no actions.
    const moved = await call("board_view_move_issues", { viewId: saved.id, numbers: [a.number], lane: "done" });
    expect(moved.triggered).toEqual([{ lane: { value: "done", label: "done" }, actions: [{ type: "addTags", tags: ["shipped"] }, { type: "moveToProject", lane: "done" }],
      issues: [{ id: a.id, number: a.number, title: "Ship me", state: "open", url: a.url, projectId: project.id }] }]);
    expect((await fresh(a.id)).labels).toEqual(["shipped"]);
    expect((await projectBoard()).cards).toEqual([{ issueId: a.id, lane: "done" }]);
    // Reordering within a lane runs nothing: the removed tag is not re-added.
    await call("board_view_add_issues", { viewId: saved.id, numbers: [b.number], lane: "done" });
    const tagged = await fresh(b.id);
    expect(tagged.labels).toEqual(["shipped"]);
    const untagged = (await call("issue_update", { issueId: b.id, body: "# Related child", expectedUpdatedAt: tagged.updatedAt })).issue;
    await call("board_view_move_issues", { viewId: saved.id, numbers: [b.number], lane: "done", position: "top" });
    expect(await fresh(b.id)).toMatchObject({ labels: [], updatedAt: untagged.updatedAt });
    // Related moves expand the cohort and report the cards they add.
    const entered = await call("board_view_add_issues", { viewId: saved.id, numbers: [parent.number], lane: "in-progress" });
    expect(entered.triggered.map((run: { lane: { value: string }; issues: Card[] }) => [run.lane.value, run.issues.map((issue) => issue.number)])).toEqual([["in_progress", [parent.number]]]);
    expect(entered.alsoAdded).toEqual([]); // b is already on this board; moveRelated moved it.
    expect(layout(await board(saved.id))["in-progress"]).toEqual([parent.number, b.number]);
    const child = await create("# Second child"), parentTwo = await create(`# Second parent\nDepends on !${child.number}`);
    const related = await call("board_view_add_issues", { viewId: saved.id, numbers: [parentTwo.number], lane: "in_progress" });
    expect(related.alsoAdded.map((card: Card & { lane: { value: string } }) => [card.number, card.lane.value])).toEqual([[child.number, "in_progress"]]);
    // Read-only issue access can arrange cards, but cannot run an action that edits issues.
    await call("board_view_set_lane_triggers", { viewId: shared.id, lanes: [{ lane: "done", actions: [{ type: "close" }] }] });
    grant(reader, "write", [shared.id]);
    await call("board_view_add_issues", { viewId: shared.id, numbers: [b.number] }, readerKey);
    const revision = (await board(shared.id)).revision;
    await denied("board_view_move_issues", { viewId: shared.id, numbers: [b.number], lane: "done" }, readerKey);
    expect((await board(shared.id)).revision).toBe(revision);
    expect((await fresh(b.id)).state).toBe("open");
    // Validation happens before any write; [] clears a lane's actions.
    for (const actions of [[{ type: "addTags", tags: ["Bad Tag"] }], [{ type: "explode" }], [{ type: "moveRelated", relation: "children", transitive: false, scope: "current", projectLane: "done" }]])
      await denied("board_view_set_lane_triggers", { viewId: saved.id, lanes: [{ lane: "done", actions }] });
    expect(await denied("board_view_set_lane_triggers", { viewId: saved.id, lanes: [{ lane: "todo", actions: [] }, { lane: "todo", actions: [] }] })).toContain("listed more than once");
    expect(await denied("board_view_set_lane_triggers", { viewId: saved.id, lanes: [{ lane: "done", actions: [{ type: "moveToProject", lane: "nowhere" }] }] })).toContain("No accessible active project destination lane");
    const cleared = await call("board_view_set_lane_triggers", { viewId: saved.id, lanes: [{ lane: "done", actions: [] }] });
    expect(cleared.lanes[0]).toMatchObject({ value: "done", actions: [] });
    expect(cleared.lanes[0].previous).toHaveLength(2);
  });

  test("lane operations configure lanes together and deletion relocates cards and cleans triggers and sync", async () => {
    const a = await create("# Todo card", { lane: "todo" }), d = await create("# Done card", { lane: "done" });
    const saved = await view("Lanes");
    await call("board_view_update_sync", { viewId: saved.id, operations: [{ op: "add", project: project.slug }] });
    const manual = await create("# Manual");
    await call("board_view_add_issues", { viewId: saved.id, numbers: [manual.number], lane: "done" });
    await call("board_view_set_lane_triggers", { viewId: saved.id, lanes: [{ lane: "done", actions: [{ type: "close" }] }] });
    let result = await call("board_view_update_lanes", { viewId: saved.id, operations: [
      { op: "create", name: "review", position: 2 }, { op: "rename", lane: "todo", name: "backlog" },
      { op: "move", lane: "review", position: 3 }, { op: "hide", lane: "backlog" }, { op: "collapse", lane: "review" },
    ] });
    const review = result.operations[0].lane.value as string;
    expect(review).toMatch(/^custom_[0-9a-f-]{36}$/);
    expect(result.operations).toEqual([
      { op: "create", lane: { value: review, label: "review" }, position: 2 }, { op: "rename", lane: { value: "todo", label: "backlog" }, from: "todo" },
      { op: "move", lane: { value: review, label: "review" }, position: 3 }, { op: "hide", lane: { value: "todo", label: "backlog" } },
      { op: "collapse", lane: { value: review, label: "review" } },
    ]);
    expect(result.lanes.map((lane: Lane) => [lane.label, lane.hidden, lane.collapsed, lane.cardCount])).toEqual([
      ["backlog", true, false, 1], ["in-progress", false, false, 0], ["review", false, true, 0], ["done", false, false, 2]]);
    expect(result).toMatchObject({ changed: true, relocated: [], availableLanes: [] });
    // Deleting a lane drops its actions and sync mapping, relocating cards to the first lane.
    result = await call("board_view_update_lanes", { viewId: saved.id, operations: [{ op: "delete", lane: "done" }] });
    expect(result.relocated.map((card: Card & { lane: { value: string } }) => [card.number, card.lane.value])).toEqual([[manual.number, "todo"]]);
    expect(result.availableLanes).toEqual([{ value: "done", label: "done", builtIn: true }]);
    expect(result.lanes[0]).toMatchObject({ value: "todo", label: "backlog", hidden: false, actions: [] });
    let state = await board(saved.id);
    expect(state.projectSync[0].mappings.map((mapping: { from: { value: string }; to: { value: string } }) => [mapping.from.value, mapping.to.value]))
      .toEqual([["todo", "todo"], ["in_progress", "in_progress"]]);
    expect(layout(state)).toEqual({ backlog: [a.number, manual.number], "in-progress": [], review: [] });
    expect(state.lanes.some((lane: Lane) => lane.actions.length)).toBe(false);
    expect((await fresh(manual.id)).state).toBe("open"); // Relocation is layout repair, not lane entry.
    expect(await denied("board_view_update_lanes", { viewId: saved.id, operations: [{ op: "delete", lane: "done" }, { op: "add", lane: "done" }] })).toContain("Unknown lane");
    result = await call("board_view_update_lanes", { viewId: saved.id, operations: [{ op: "add", lane: "done", position: 1 }] });
    expect(result.lanes.map((lane: Lane) => [lane.value, lane.cardCount])).toEqual([["done", 0], ["todo", 2], ["in_progress", 0], [review, 0]]);
    expect(await call("board_view_update_lanes", { viewId: saved.id, operations: [{ op: "show", lane: "backlog" }] })).toMatchObject({ changed: false, revision: result.revision });
    for (const [operations, message] of [
      [[{ op: "create", name: "In Review" }], "Invalid lane name"], [[{ op: "create", name: "review" }], "already exists"],
      [[{ op: "rename", lane: "review", name: "done" }], "already exists"], [[{ op: "move", lane: "nowhere", position: 1 }], "Unknown lane"],
      [[{ op: "delete", lane: "done" }, { op: "delete", lane: "backlog" }, { op: "delete", lane: "in-progress" }, { op: "delete", lane: "review" }], "Keep at least one lane"],
      [[{ op: "add", lane: "todo" }], "already on the board"],
    ] as const) expect(await denied("board_view_update_lanes", { viewId: saved.id, operations })).toContain(message);
    // A renamed built-in lane's default name may be taken; deleting it would duplicate that name.
    await call("board_view_update_lanes", { viewId: saved.id, operations: [{ op: "rename", lane: "done", name: "finished" }, { op: "create", name: "done" }] });
    expect(await denied("board_view_update_lanes", { viewId: saved.id, operations: [{ op: "delete", lane: "finished" }] })).toContain("Rename the other done lane");
    expect((await fresh(a.id)).updatedAt).toBe(a.updatedAt);
    expect((await fresh(d.id)).state).toBe("open");
  });

  test("project sync pulls cards down while mirrored lanes push board moves back up", async () => {
    const a = await create("# Alpha todo", { lane: "todo" }), b = await create("# Alpha done", { lane: "done" });
    const saved = await view("Synced");
    const local = { id: project.id, slug: project.slug, name: "Local project" };
    // Lanes can push to project boards through triggers until sync makes them mirror project lanes.
    await call("board_view_set_lane_triggers", { viewId: saved.id, lanes: [
      { lane: "done", actions: [{ type: "moveToProject", lane: "done" }] },
      { lane: "in-progress", actions: [{ type: "moveRelated", relation: "children", transitive: false, scope: "both" }] },
    ] });
    const added = await call("board_view_update_sync", { viewId: saved.id, operations: [{ op: "add", project: project.slug }] });
    expect(added.operations).toEqual([{ op: "add", project: local }]);
    expect(added.projectSync).toEqual([{ projectId: project.id, project: { ...local, archived: false, url: `http://localhost:3000/w/test-workspace/projects/${project.slug}` },
      mappings: [["todo", "todo"], ["in_progress", "in-progress"], ["done", "done"]].map(([value, label]) => ({ from: { value, label }, to: { value, label } })) }]);
    expect(added.mirroredLanes).toEqual([["todo", "todo"], ["in_progress", "in-progress"], ["done", "done"]]
      .map(([value, label]) => ({ value, label, mirrors: [{ project: local, lane: { value, label } }] })));
    expect(added.triggersChanged).toEqual([
      { lane: { value: "in_progress", label: "in-progress" }, before: { type: "moveRelated", relation: "children", transitive: false, scope: "both" },
        after: { type: "moveRelated", relation: "children", transitive: false, scope: "current" } },
      { lane: { value: "done", label: "done" }, before: { type: "moveToProject", lane: "done" }, after: null },
    ]);
    expect(added.cardsAdded.map((card: Card & { lane: { value: string } }) => [card.number, card.lane.value])).toEqual([[a.number, "todo"], [b.number, "done"]]);
    expect((await board(saved.id)).lanes.map((lane: Lane & { mirrors: unknown[] }) => [lane.value, lane.actions.length, lane.mirrors.length]))
      .toEqual([["todo", 0, 1], ["in_progress", 1, 1], ["done", 0, 1]]);
    // A move into a mirrored lane also moves the issue on its project board, so the next pull keeps it.
    const pushed = await call("board_view_move_issues", { viewId: saved.id, numbers: [a.number], lane: "done" });
    expect(pushed).toMatchObject({ revertedBySync: [], triggered: [], projectMovesSkipped: [] });
    expect(pushed.projectMoves).toEqual([{ id: a.id, number: a.number, title: "Alpha todo", state: "open", url: a.url, projectId: project.id,
      project: local, from: { value: "todo", label: "todo" }, to: { value: "done", label: "done" } }]);
    expect((await projectBoard()).cards).toContainEqual({ issueId: a.id, lane: "done" });
    // Reordering synced cards within a lane is the board view's own: it persists, runs nothing
    // and leaves the project board's order (a was appended there) unchanged.
    const projectOrder = (await projectBoard()).cards.map((card) => card.issueId);
    const top = await call("board_view_move_issues", { viewId: saved.id, numbers: [a.number], lane: "done", position: "top" });
    expect(top).toMatchObject({ changed: true, revertedBySync: [], triggered: [], projectMoves: [], projectMovesSkipped: [] });
    expect(layout(await board(saved.id)).done).toEqual([a.number, b.number]);
    expect((await projectBoard()).cards.map((card) => card.issueId)).toEqual(projectOrder);
    expect(projectOrder.indexOf(b.id)).toBeLessThan(projectOrder.indexOf(a.id));
    // Mirrored lanes cannot also move issues on project boards.
    for (const action of [{ type: "moveToProject", lane: "done" }, { type: "moveRelated", relation: "parents", transitive: true, scope: "project" }])
      expect(await denied("board_view_set_lane_triggers", { viewId: saved.id, lanes: [{ lane: "todo", actions: [action] }] })).toContain("mirrors project-board lanes");
    // An unmapped lane does not mirror: the project placement wins over a local move.
    const pull = await view("Pull only");
    expect((await call("board_view_update_sync", { viewId: pull.id, operations: [{ op: "add", project: project.slug, mapping: { done: "in-progress" } }] })).triggersChanged).toEqual([]);
    const reverted = await call("board_view_move_issues", { viewId: pull.id, numbers: [b.number], lane: "todo" });
    expect(reverted.revertedBySync.map((card: Card & { lane: { value: string } }) => [card.number, card.lane.value])).toEqual([[b.number, "in_progress"]]);
    expect([reverted.projectMoves, reverted.projectMovesSkipped]).toEqual([[], []]);
    expect((await projectBoard()).cards).toContainEqual({ issueId: b.id, lane: "done" });
    const stays = await call("board_view_remove_issues", { viewId: pull.id, numbers: [b.number] });
    expect([stays.removed, stays.stillOnBoard.map((card: Card) => card.number)]).toEqual([[], [b.number]]);
    // Manually added cards of a mirrored project join its board too. Mapping edits merge and null unmaps.
    const manual = await create("# Manual");
    const placed = await call("board_view_add_issues", { viewId: saved.id, numbers: [manual.number] });
    expect(placed.projectMoves.map((card: Card & { from: unknown; to: { value: string } }) => [card.number, card.from, card.to.value])).toEqual([[manual.number, null, "todo"]]);
    const unmapped = await call("board_view_update_sync", { viewId: saved.id, operations: [{ op: "map", project: project.slug, mapping: { done: null, todo: "in-progress" } }] });
    expect(unmapped.projectSync[0].mappings.map((mapping: { from: { value: string }; to: { value: string } }) => [mapping.from.value, mapping.to.value]))
      .toEqual([["todo", "in_progress"], ["in_progress", "in_progress"]]);
    // in-progress now receives two lanes of the project, so no lane mirrors.
    expect([unmapped.mirroredLanes, unmapped.triggersChanged]).toEqual([[], []]);
    expect(unmapped.cardsRemoved.map((card: Card) => card.number)).toEqual([b.number]);
    // Removing a source keeps manual cards and saved triggers.
    const removed = await call("board_view_update_sync", { viewId: saved.id, operations: [{ op: "remove", project: project.id }] });
    expect(removed.projectSync).toEqual([]);
    const state = await board(saved.id);
    expect(layout(state)).toEqual({ todo: [manual.number], "in-progress": [], done: [a.number] });
    expect(state.lanes.map((lane: Lane) => lane.actions.length)).toEqual([0, 1, 0]);
    for (const [operations, message] of [
      [[{ op: "map", project: project.slug, mapping: { todo: "done" } }], "not a sync source"],
      [[{ op: "add", project: "missing" }], "not found or not readable"],
      [[{ op: "add", project: project.slug, mapping: { review: "todo" } }], "Unknown lane \\\"review\\\" on project"],
      [[{ op: "add", project: project.slug, mapping: { todo: "review" } }], "Unknown lane"],
      [[{ op: "add", project: project.slug }, { op: "add", project: project.slug }], "already a sync source"],
      [[{ op: "remove", project: project.slug }], "not a sync source"],
    ] as const) expect(await denied("board_view_update_sync", { viewId: saved.id, operations })).toContain(message);
    expect(await denied("board_view_update_sync", { viewId: saved.id, operations: [{ op: "add", project: project.slug }], reverseTriggers: false })).toContain("reverseTriggers");
    // Archived sources still pull and mirror, but their issues keep their project placement.
    await call("board_view_set_lane_triggers", { viewId: pull.id, lanes: [{ lane: "todo", actions: [{ type: "moveToProject", lane: "done" }] }] });
    await call("board_view_update_lanes", { viewId: pull.id, operations: [{ op: "delete", lane: "done" }] });
    const p = (await call("project_list", {})).projects.find((item: { id: string }) => item.id === project.id);
    await call("project_archive", { project: project.slug, expectedRevision: p.revision });
    const archived = await call("board_view_update_sync", { viewId: pull.id, operations: [{ op: "matchLabels", project: project.slug }] });
    expect(archived.mirroredLanes.map((lane: { value: string }) => lane.value)).toEqual(["todo", "in_progress"]);
    expect(archived.triggersChanged).toEqual([{ lane: { value: "todo", label: "todo" }, before: { type: "moveToProject", lane: "done" }, after: null }]);
    const kept = await call("board_view_move_issues", { viewId: pull.id, numbers: [manual.number], lane: "in-progress" });
    expect(kept.projectMovesSkipped.map((card: Card & { lane: { value: string }; reason: string }) => [card.number, card.lane.value, card.reason])).toEqual([[manual.number, "in_progress", "archived"]]);
    expect(kept.revertedBySync.map((card: Card & { lane: { value: string } }) => [card.number, card.lane.value])).toEqual([[manual.number, "todo"]]);
    expect((await call("board_view_update_sync", { viewId: pull.id, operations: [{ op: "disable" }] })).projectSync).toEqual([]);
  });

  test("board tools enforce view permissions and re-apply only stale-revision conflicts", async () => {
    const one = await create("# One"), two = await create("# Two"), three = await create("# Three");
    allowSharing();
    const team = await view("Team", "board", { visibility: "workspace" }), mine = await view("Mine");
    expect(await denied("board_view_get", { viewId: team.id }, otherKey)).toContain("404");
    grant(reader, "read", [team.id]);
    expect((await board(team.id, readerKey)).view).toMatchObject({ id: team.id, access: "read", canManage: false });
    for (const [name, args] of [["board_view_add_issues", { numbers: [one.number] }], ["board_view_remove_issues", { numbers: [one.number] }],
      ["board_view_move_issues", { numbers: [one.number], lane: "done" }], ["board_view_update_lanes", { operations: [{ op: "hide", lane: "done" }] }],
      ["board_view_set_lane_triggers", { lanes: [{ lane: "done", actions: [] }] }], ["board_view_update_sync", { operations: [{ op: "disable" }] }]] as const) {
      expect(await denied(name, { viewId: team.id, ...args }, readerKey)).toContain("read-only");
      await denied(name, { viewId: team.id, ...args }, readKey);
    }
    app.db.query("UPDATE workspace_members SET role='admin',viewScope='all',viewPermission='write' WHERE userId=?").run(other);
    expect(await denied("board_view_get", { viewId: mine.id }, otherKey)).toContain("404");
    expect(await denied("board_view_get", { viewId: (await view("Table", "table")).id })).toContain("not a board");
    await call("board_view_add_issues", { viewId: mine.id, numbers: [one.number] });
    const original = app.request;
    let conflicts = 0, patches = 0;
    // Simulate another tab saving between the tool's read and its write.
    app.request = ((input: string, init?: RequestInit, ...rest: unknown[]) => {
      if (input === `/api/views/${mine.id}/board` && init?.method === "PATCH") {
        patches++;
        if (conflicts > 0) {
          conflicts--;
          app.db.query("INSERT OR IGNORE INTO view_board_cards VALUES (?,?,?,?)").run(mine.id, two.id, "todo", 50);
          app.db.query("UPDATE views SET revision=revision+1 WHERE id=?").run(mine.id);
        }
      }
      return (original as (...args: unknown[]) => Promise<Response>)(input, init, ...rest);
    }) as typeof app.request;
    try {
      conflicts = 1;
      const added = await call("board_view_add_issues", { viewId: mine.id, numbers: [three.number] });
      expect(added).toMatchObject({ changed: true });
      expect(layout(await board(mine.id))).toEqual({ todo: [one.number, two.number, three.number], "in-progress": [], done: [] });
      conflicts = 3;
      expect(await denied("board_view_move_issues", { viewId: mine.id, numbers: [one.number], lane: "done" })).toContain("kept changing");
      // A lane action's own conflict (here: an archived project) is a real failure, never retried.
      await call("board_view_set_lane_triggers", { viewId: mine.id, lanes: [{ lane: "done", actions: [{ type: "close" }] }] });
      app.db.query("UPDATE projects SET archivedAt=?,archivedById=? WHERE id=?").run(timestamp, owner, project.id);
      patches = 0;
      expect(await denied("board_view_move_issues", { viewId: mine.id, numbers: [one.number], lane: "done" })).toContain("Project is archived");
      expect(patches).toBe(1);
    } finally { app.request = original; }
    expect(layout(await board(mine.id))).toEqual({ todo: [one.number, two.number, three.number], "in-progress": [], done: [] });
  });

  test("board schemas reject missing targets, unknown operations and unsafe identifiers", async () => {
    const saved = await view("Validation"), issue = await create("# Valid");
    for (const [name, args] of [
      ["board_view_add_issues", { viewId: saved.id }], ["board_view_add_issues", { viewId: saved.id, numbers: Array.from({ length: 101 }, (_, i) => i + 1) }],
      ["board_view_move_issues", { viewId: saved.id, numbers: [issue.number] }], ["board_view_move_issues", { viewId: saved.id, numbers: [issue.number], lane: "todo", position: "middle" }],
      ["board_view_move_issues", { viewId: saved.id, numbers: [issue.number], lane: "todo", beforeNumber: 1, beforeIssueId: issue.id }],
      ["board_view_update_lanes", { viewId: saved.id, operations: [] }], ["board_view_update_lanes", { viewId: saved.id, operations: [{ op: "explode", lane: "todo" }] }],
      ["board_view_update_lanes", { viewId: saved.id, operations: [{ op: "hide", lane: "todo", extra: true }] }],
      ["board_view_set_lane_triggers", { viewId: saved.id, lanes: [] }], ["board_view_update_sync", { viewId: saved.id, operations: [{ op: "add" }] }],
      ["board_view_get", { viewId: "../views" }], ["board_view_get", { viewId: saved.id, limit: 0 }], ["view_create", { name: " ", kind: "board" }],
      ["view_create", { name: "Bad", kind: "list" }], ["view_update", { viewId: saved.id, name: "No revision" }], ["view_set_filters", { viewId: saved.id, search: "x".repeat(1001), expectedRevision: 1 }],
      ["table_view_get", { viewId: saved.id, limit: 201 }],
    ] as const) await denied(name, args);
    expect((await board(saved.id)).revision).toBe(1);
  });
});
