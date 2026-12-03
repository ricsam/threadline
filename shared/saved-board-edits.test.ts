import { expect, test } from "bun:test";
import { applyLaneOperations, parseLaneActions, resolveBoardLane, setLaneTriggers, type PersonalBoardConfig } from "./saved-board-edits";
import { exactLaneMapping } from "./board-project-sync";
import { issueTargetList, normalizeFilterInput } from "./view-operations";
import { defaultIssueFilters } from "./issue-filters";
import { ViewOperationError } from "./view-errors";

const custom = "custom_00000000-0000-4000-8000-000000000001";
const board = (extra: Partial<PersonalBoardConfig> = {}): PersonalBoardConfig => ({
  name: "Board", filters: defaultIssueFilters, search: "", lanes: ["todo", custom, "done"],
  customLanes: [{ value: custom, label: "review" }], laneLabels: { todo: "backlog" }, collapsedLanes: [], hiddenLanes: [],
  laneTriggers: { done: [{ type: "close" }], [custom]: [{ type: "reopen" }] },
  projectSync: [{ projectId: "p", laneMapping: { todo: "todo", done: "done", review: custom } }],
  cards: [{ issueId: "1", lane: "done" }, { issueId: "2", lane: "todo" }, { issueId: "3", lane: custom }],
  ...extra,
});
const ids = (() => { let next = 2; return () => `custom_00000000-0000-4000-8000-00000000000${next++}`; })();

test("lane references prefer stable values, then exact unique names, and can require active lanes", () => {
  const current = board({ lanes: ["todo", custom] });
  expect(resolveBoardLane(current, "todo")).toMatchObject({ value: "todo", label: "backlog", builtIn: true, active: true });
  expect(resolveBoardLane(current, "backlog").value).toBe("todo");
  expect(resolveBoardLane(current, "review")).toMatchObject({ value: custom, builtIn: false });
  expect(resolveBoardLane(current, "done")).toMatchObject({ value: "done", active: false });
  expect(() => resolveBoardLane(current, "done", { active: true })).toThrow("is not on the board");
  expect(() => resolveBoardLane(current, "Backlog")).toThrow(ViewOperationError);
  // A value always wins over another lane's identical name.
  expect(resolveBoardLane({ lanes: ["todo", custom], customLanes: [{ value: custom, label: "todo" }], laneLabels: { todo: "backlog" } }, "todo").value).toBe("todo");
});

test("lane operations stage edits in order and deletion repairs layout like Manage lanes", () => {
  const original = board({ hiddenLanes: ["todo"], collapsedLanes: [custom] });
  const { config, results, deleted } = applyLaneOperations(original, [
    { op: "create", name: "qa", position: 1 }, { op: "rename", lane: "review", name: "checking" },
    { op: "move", lane: "done", position: 1 }, { op: "delete", lane: "checking" }, { op: "collapse", lane: "qa" },
  ], ids);
  const qa = results[0]!.lane.value;
  expect(results.map((result) => [result.op, result.lane.label, result.position ?? null, result.from ?? null])).toEqual([
    ["create", "qa", 1, null], ["rename", "checking", null, "review"], ["move", "done", 1, null], ["delete", "checking", null, null], ["collapse", "qa", null, null],
  ]);
  expect(deleted).toEqual([custom]);
  expect(config.lanes).toEqual(["done", qa, "todo"]);
  expect(config.customLanes).toEqual([{ value: qa, label: "qa" }]);
  expect(config.laneLabels).toEqual({ todo: "backlog" });
  expect(config.laneTriggers).toEqual({ done: [{ type: "close" }] });
  expect(config.projectSync).toEqual([{ projectId: "p", laneMapping: { todo: "todo", done: "done" } }]);
  // Removed lanes' cards append to the new first lane, which is shown and expanded.
  expect(config.cards).toEqual([{ issueId: "1", lane: "done" }, { issueId: "2", lane: "todo" }, { issueId: "3", lane: "done" }]);
  expect([config.hiddenLanes, config.collapsedLanes]).toEqual([["todo"], [qa]]);
  expect(original.lanes).toEqual(["todo", custom, "done"]); // Inputs are never mutated.
});

test("built-in lanes become default-named templates that can only return in a later request", () => {
  const { config, results } = applyLaneOperations(board(), [{ op: "delete", lane: "backlog" }]);
  expect(results[0]!.lane).toEqual({ value: "todo", label: "backlog" });
  expect(config.lanes).toEqual([custom, "done"]);
  expect(config.laneLabels).toEqual({});
  expect(config.cards.map((card) => card.lane)).toEqual(["done", custom, custom]);
  expect(() => applyLaneOperations(board(), [{ op: "delete", lane: "todo" }, { op: "add", lane: "todo" }])).toThrow("Unknown lane");
  const restored = applyLaneOperations(config, [{ op: "add", lane: "todo", position: 2 }]);
  expect(restored.config.lanes).toEqual([custom, "todo", "done"]);
  expect(restored.results[0]!.lane).toEqual({ value: "todo", label: "todo" });
});

test("lane operations reject invalid, duplicate and unsafe changes with explanations", () => {
  const cases: [Parameters<typeof applyLaneOperations>[1], string][] = [
    [[{ op: "create", name: "In Review" }], "Invalid lane name"], [[{ op: "create", name: "1st" }], "Invalid lane name"],
    [[{ op: "create", name: "done" }], "already exists"], [[{ op: "rename", lane: "done", name: "Backlog" }], "Invalid lane name"],
    [[{ op: "rename", lane: "done", name: "backlog" }], "already exists"], [[{ op: "add", lane: "done" }], "already on the board"],
    [[{ op: "hide", lane: "in_progress" }], "is not on the board"], [[{ op: "move", lane: "nowhere", position: 1 }], "Unknown lane"],
    [[{ op: "delete", lane: "todo" }, { op: "delete", lane: "done" }, { op: "delete", lane: "review" }], "Keep at least one lane"],
    // Deleting a renamed built-in restores its default name, which another lane now uses.
    [[{ op: "rename", lane: "done", name: "finished" }, { op: "create", name: "done" }, { op: "delete", lane: "finished" }], "Rename the other done lane"],
  ];
  for (const [operations, message] of cases) expect(() => applyLaneOperations(board(), operations, ids)).toThrow(message);
  const full = board({ customLanes: Array.from({ length: 30 }, (_, i) => ({ value: `custom_00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, label: `lane-${i}` })) });
  expect(() => applyLaneOperations(full, [{ op: "create", name: "extra" }])).toThrow("at most 30 custom lanes");
  // No-op edits leave the configuration unchanged.
  expect(applyLaneOperations(board(), [{ op: "show", lane: "done" }, { op: "rename", lane: "done", name: "done" }]).config).toEqual(board());
});

test("lane actions are parsed strictly and set per lane, [] clearing a lane", () => {
  expect(parseLaneActions([{ type: "addTags", tags: ["a", "a", "b-c"] }, { type: "moveRelated", relation: "both", transitive: true, scope: "project", projectLane: "done" }]))
    .toEqual([{ type: "addTags", tags: ["a", "b-c"] }, { type: "moveRelated", relation: "both", transitive: true, scope: "project", projectLane: "done" }]);
  for (const [actions, message] of [
    [{}, "must be an array"], [Array(21).fill({ type: "close" }), "at most 20"], [[{ type: "close", lane: "x" }], "unsupported field"],
    [[{ type: "comment", body: "  " }], "body must be non-empty"], [[{ type: "removeTags", tags: [] }], "tags must list"],
    [[{ type: "moveRelated", relation: "children", transitive: false, scope: "current", projectLane: "done" }], "projectLane"],
    [[{ type: "moveToProject" }], "lane must be non-empty"], [["close"], "expected an object"], [[{ type: "teleport" }], "unknown type"],
  ] as const) expect(() => parseLaneActions(actions)).toThrow(message);
  const { laneTriggers, results } = setLaneTriggers(board(), [{ lane: "backlog", actions: [{ type: "comment", body: "Hi" }] }, { lane: "done", actions: [] }]);
  expect(laneTriggers).toEqual({ todo: [{ type: "comment", body: "Hi" }], [custom]: [{ type: "reopen" }] });
  expect(results).toEqual([{ lane: { value: "todo", label: "backlog" }, previous: [] }, { lane: { value: "done", label: "done" }, previous: [{ type: "close" }] }]);
  expect(() => setLaneTriggers(board(), [{ lane: "done", actions: [] }, { lane: "done", actions: [] }])).toThrow("listed more than once");
  expect(() => setLaneTriggers(board(), [{ lane: "done", actions: [{ type: "addTags", tags: ["#x"] }] as never }])).toThrow(`Lane "done": Action 1`);
  // A lane mirroring project-board lanes cannot also move issues on project boards.
  const synced = { ...board(), projectSync: { projectId: "p", laneMapping: { done: "done", todo: "todo", backlog: "todo" } } };
  for (const action of [{ type: "moveToProject", lane: "done" }, { type: "moveRelated", relation: "children", transitive: false, scope: "both" }] as const)
    expect(() => setLaneTriggers(synced, [{ lane: "done", actions: [{ type: "close" }, action] }])).toThrow(`Lane "done": action 2 moves issues on project boards`);
  expect(setLaneTriggers(synced, [{ lane: "done", actions: [{ type: "moveRelated", relation: "children", transitive: false, scope: "current" }] },
    { lane: "backlog", actions: [{ type: "moveToProject", lane: "done" }] }]).laneTriggers.todo).toEqual([{ type: "moveToProject", lane: "done" }]);
});

test("sync label matching, issue targets and friendly filter input match the stored formats", () => {
  const source = [{ value: "todo", label: "todo" }, { value: "custom_a", label: "review" }, { value: "custom_b", label: "dup" }, { value: "custom_c", label: "dup" }];
  const destination = [{ value: "todo", label: "todo" }, { value: "custom_x", label: "review" }, { value: "custom_y", label: "dup" }];
  expect(exactLaneMapping(source, destination)).toEqual({ todo: "todo", custom_a: "custom_x" });
  expect(issueTargetList({ issueIds: ["5", "5"], numbers: [2, 2, 3] })).toEqual([{ issueId: "5" }, { number: 2 }, { number: 3 }]);
  expect(() => issueTargetList({})).toThrow("at least one issue");
  expect(() => issueTargetList({ numbers: Array.from({ length: 101 }, (_, i) => i + 1) })).toThrow("at most 100");
  const projects = [{ id: "3d9f0c1e-0000-4000-8000-000000000000", slug: "web" }];
  expect(normalizeFilterInput({ conditions: [
    { field: "labels", value: "#bug" }, { id: "filter-1", field: "creator", value: "u1" },
    { field: "project", operator: "isOneOf", values: ["web", "none", projects[0]!.id] }, { field: "labels", value: "label:ok" },
  ] }, projects)).toEqual({ conjunction: "and", conditions: [
    { id: "filter-2", field: "labels", operator: "is", value: "label:bug" }, { id: "filter-1", field: "creator", operator: "is", value: "user:u1" },
    { id: "filter-3", field: "project", operator: "isOneOf", value: "", values: [projects[0]!.id, "none", projects[0]!.id] },
    { id: "filter-4", field: "labels", operator: "is", value: "label:ok" },
  ] });
  expect(() => normalizeFilterInput({ conditions: [{ field: "assignee" as never }] })).toThrow("Unknown filter field");
});
