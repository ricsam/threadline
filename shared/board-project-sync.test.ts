import { expect, test } from "bun:test";
import type { BoardLaneAction, BoardProjectSync } from "./types";
import { boardProjectSyncs, mapBoardProjectSyncs, MAX_BOARD_SYNC_PROJECTS, mirroredLaneConflicts, mirroredLanes, withoutMirroredProjectMoves } from "./board-project-sync";

const one: BoardProjectSync = { projectId: "one", laneMapping: { todo: "done" } };
const two: BoardProjectSync = { projectId: "two", laneMapping: { todo: "todo" } };
const clear = (sync: BoardProjectSync) => ({ ...sync, laneMapping: {} });

test("normalization accepts legacy, ordered array and empty inputs", () => {
  expect(MAX_BOARD_SYNC_PROJECTS).toBe(30);
  expect(boardProjectSyncs(undefined)).toEqual([]);
  expect(boardProjectSyncs(null)).toEqual([]);
  expect(boardProjectSyncs(one)).toEqual([one]);
  expect(boardProjectSyncs([two, one])).toEqual([two, one]);
  expect(boardProjectSyncs([])).toEqual([]);
});

test("mapping preserves shape and ordering without mutating inputs", () => {
  expect(mapBoardProjectSyncs(undefined, clear)).toBeNull();
  expect(mapBoardProjectSyncs(null, clear)).toBeNull();
  expect(mapBoardProjectSyncs([], clear)).toEqual([]);
  expect(mapBoardProjectSyncs(one, clear)).toEqual({ projectId: "one", laneMapping: {} });
  expect(mapBoardProjectSyncs([two, one], clear)).toEqual([{ projectId: "two", laneMapping: {} }, { projectId: "one", laneMapping: {} }]);
  expect(one.laneMapping).toEqual({ todo: "done" });
  expect(two.laneMapping).toEqual({ todo: "todo" });
});

const source = (projectId: string, laneMapping: Record<string, string>): BoardProjectSync => ({ projectId, laneMapping });
const move = (lane: string): BoardLaneAction => ({ type: "moveToProject", lane });
const related = (scope: "current" | "project" | "both", projectLane?: string): BoardLaneAction =>
  ({ type: "moveRelated", relation: "children", transitive: true, scope, ...(projectLane ? { projectLane } : {}) });
const close: BoardLaneAction = { type: "close" };

test("a lane mirrors when every contributing project maps exactly one of its lanes into it", () => {
  expect(mirroredLanes(null)).toEqual(new Map());
  expect(mirroredLanes([])).toEqual(new Map());
  // Legacy single-source objects and arrays read alike; unmapped lanes never mirror.
  expect(mirroredLanes(source("a", { todo: "todo", done: "done" }))).toEqual(new Map([["todo", new Map([["a", "todo"]])], ["done", new Map([["a", "done"]])]]));
  // Different projects may contribute different (even custom) lanes: each issue follows its own.
  expect(mirroredLanes([source("a", { custom_a: "review" }), source("b", { qa: "review" })]).get("review"))
    .toEqual(new Map([["a", "custom_a"], ["b", "qa"]]));
});

test("several lanes of one project make a special, unmirrored lane for every project", () => {
  const sync = [source("a", { todo: "todo", backlog: "todo", done: "done" }), source("b", { todo: "todo" })];
  expect([...mirroredLanes(sync).keys()]).toEqual(["done"]);
  expect(mirroredLaneConflicts({ todo: [move("todo")], done: [close] }, sync)).toEqual([]);
});

test("conflicts list project-board moves on mirrored lanes only", () => {
  const sync = source("a", { todo: "todo", done: "done" });
  const triggers = { todo: [close, move("done"), related("current"), related("project"), related("both", "done")], in_progress: [move("done")] };
  expect(mirroredLaneConflicts(triggers, sync)).toEqual([
    { lane: "todo", index: 1, action: move("done") },
    { lane: "todo", index: 3, action: related("project") },
    { lane: "todo", index: 4, action: related("both", "done") },
  ]);
  expect(mirroredLaneConflicts(undefined, sync)).toEqual([]);
  expect(mirroredLaneConflicts(triggers, null)).toEqual([]);
});

test("superseding removes project moves and limits related moves to this board, in order", () => {
  const sync = source("a", { todo: "todo", done: "done" });
  const triggers = { todo: [close, move("todo"), related("both", "done")], done: [move("done")], in_progress: [move("done")] };
  const { laneTriggers, changes } = withoutMirroredProjectMoves(triggers, sync);
  expect(laneTriggers).toEqual({ todo: [close, related("current")], in_progress: [move("done")] });
  expect(changes).toEqual([
    { lane: "todo", before: move("todo"), after: null },
    { lane: "todo", before: related("both", "done"), after: related("current") },
    { lane: "done", before: move("done"), after: null },
  ]);
  // The input is never mutated, and valid configuration is returned unchanged.
  expect(triggers.todo).toHaveLength(3);
  const valid = { todo: [close] };
  expect(withoutMirroredProjectMoves(valid, sync)).toEqual({ laneTriggers: valid, changes: [] });
  expect(withoutMirroredProjectMoves(undefined, sync)).toEqual({ laneTriggers: {}, changes: [] });
});
