import { expect, test } from "bun:test";
import {
  configurePersonalLanes,
  boardConfig,
  SavedBoardSaveQueue,
  type PersonalBoardConfig,
  type SavedBoard,
  type SaveState,
} from "./personal-boards";
import { defaultIssueFilters } from "../../shared/issue-filters";

const first = { projectId: "a", laneMapping: { todo: "todo", done: "done" } };
const second = { projectId: "b", laneMapping: { in_progress: "done", done: "todo" } };
const config = (projectSync: PersonalBoardConfig["projectSync"]): PersonalBoardConfig => ({
  name: "Combined", filters: defaultIssueFilters, search: "", lanes: ["todo", "done"], customLanes: [],
  collapsedLanes: [], hiddenLanes: [], projectSync, cards: [{ issueId: "1", lane: "done" }, { issueId: "2", lane: "todo" }],
});

test("deleting a saved lane cleans every source mapping and only relocates existing cards", () => {
  const board = config([first, second]);
  const changed = configurePersonalLanes(board, { lanes: ["todo"], customLanes: [], deletedLanes: ["done"] });
  expect(changed.projectSync).toEqual([
    { projectId: "a", laneMapping: { todo: "todo" } },
    { projectId: "b", laneMapping: { done: "todo" } },
  ]);
  expect(changed.cards).toEqual([{ issueId: "2", lane: "todo" }, { issueId: "1", lane: "todo" }]);
  expect(board.projectSync).toEqual([first, second]);
});

test("legacy source shape and untouched mappings survive configuration round trips", () => {
  const board = config(first);
  expect(boardConfig(board).projectSync).toEqual(first);
  expect(configurePersonalLanes(board, { lanes: ["todo", "done"], customLanes: [], deletedLanes: [] }).projectSync).toEqual(first);
});

test("explicit disabling never inherits previous sources", () => {
  const board = config([first, second]);
  for (const projectSync of [null, []]) {
    expect(configurePersonalLanes(board, { lanes: ["todo", "done"], customLanes: [], deletedLanes: [], projectSync }).projectSync).toEqual(projectSync);
  }
});

function savedBoard(cards: SavedBoard["cards"], revision = 1): SavedBoard {
  return {
    id: "v1",
    workspaceId: "w1",
    name: "Board",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    revision,
    filters: defaultIssueFilters,
    search: "",
    lanes: ["todo", "in_progress", "done"],
    customLanes: [],
    laneLabels: {},
    laneTriggers: {},
    projectSync: null,
    cards,
    collapsedLanes: [],
    hiddenLanes: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("SavedBoardSaveQueue replays queued rapid card moves over server-added triggered/synced cards", async () => {
  const initial = savedBoard([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "todo" },
  ]);
  const patches: { cards: SavedBoard["cards"]; revision: number }[] = [];
  const call1 = deferred<SavedBoard>();
  const call2 = deferred<SavedBoard>();
  const states: SaveState[] = [];
  let latest = initial;

  const queue = new SavedBoardSaveQueue(
    initial,
    async (cfg, revision) => {
      patches.push({ cards: cfg.cards, revision });
      return patches.length === 1 ? call1.promise : call2.promise;
    },
    async () => initial,
    (state) => states.push(state),
    (board) => { latest = board; },
  );

  // Move 1 starts PATCH #1 immediately.
  latest = queue.enqueueCardOp({ kind: "move", ids: ["1"], lane: "in_progress", beforeIssueId: null });
  expect(patches).toHaveLength(1);
  // While PATCH #1 is in flight, rapid Move 2 is queued optimistically.
  latest = queue.enqueueCardOp({ kind: "move", ids: ["2"], lane: "done", beforeIssueId: null });
  expect(latest.cards).toEqual([
    { issueId: "1", lane: "in_progress" },
    { issueId: "2", lane: "done" },
  ]);
  expect(patches).toHaveLength(1);

  // Server responds to PATCH #1 with an extra server-added card "99" (from a trigger or projectSync)!
  call1.resolve(savedBoard([
    { issueId: "2", lane: "todo" },
    { issueId: "1", lane: "in_progress" },
    { issueId: "99", lane: "in_progress" },
  ], 2));
  await new Promise((resolve) => setTimeout(resolve, 0));

  // PATCH #2 must keep server-added card "99" AND include queued Move 2 for card "2"!
  expect(patches).toHaveLength(2);
  expect(patches[1]!.revision).toBe(2);
  expect(patches[1]!.cards).toEqual([
    { issueId: "1", lane: "in_progress" },
    { issueId: "99", lane: "in_progress" },
    { issueId: "2", lane: "done" },
  ]);

  call2.resolve(savedBoard(patches[1]!.cards, 3));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(states.at(-1)).toBe("saved");
  expect(latest.cards).toEqual(patches[1]!.cards);
});

test("SavedBoardSaveQueue retry preserves queued card ops whether the failed attempt landed or not", async () => {
  // Case A: failed PATCH #1 actually landed on the server (lost response), queued Move 2 still flushes once.
  const initial = savedBoard([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "todo" },
  ]);
  let attempt = 0;
  let remote = initial;
  const call1 = deferred<SavedBoard>();
  const states: SaveState[] = [];
  const queue = new SavedBoardSaveQueue(
    initial,
    async (cfg, revision) => {
      attempt++;
      if (attempt === 1) {
        remote = savedBoard(cfg.cards, revision + 1);
        return call1.promise;
      }
      remote = savedBoard(cfg.cards, revision + 1);
      return remote;
    },
    async () => remote,
    (state) => states.push(state),
  );

  queue.enqueueCardOp({ kind: "move", ids: ["1"], lane: "in_progress", beforeIssueId: null });
  queue.enqueueCardOp({ kind: "move", ids: ["2"], lane: "done", beforeIssueId: null });
  call1.reject(new Error("Network dropped"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(states.at(-1)).toBe("error");

  await queue.retry();
  expect(states.at(-1)).toBe("saved");
  expect(remote.revision).toBe(3);
  expect(remote.cards).toEqual([
    { issueId: "1", lane: "in_progress" },
    { issueId: "2", lane: "done" },
  ]);

  // Case B: failed PATCH #1 never reached server (remote unchanged); retry replays BOTH moves cleanly.
  const initialB = savedBoard([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "todo" },
  ]);
  let attemptB = 0;
  let remoteB = initialB;
  const callB1 = deferred<SavedBoard>();
  const statesB: SaveState[] = [];
  const queueB = new SavedBoardSaveQueue(
    initialB,
    async (cfg, revision) => {
      attemptB++;
      if (attemptB === 1) return callB1.promise;
      remoteB = savedBoard(cfg.cards, revision + 1);
      return remoteB;
    },
    async () => remoteB,
    (state) => statesB.push(state),
  );

  queueB.enqueueCardOp({ kind: "move", ids: ["1"], lane: "in_progress", beforeIssueId: null });
  queueB.enqueueCardOp({ kind: "move", ids: ["2"], lane: "done", beforeIssueId: null });
  callB1.reject(new Error("Offline"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(statesB.at(-1)).toBe("error");

  await queueB.retry();
  expect(statesB.at(-1)).toBe("saved");
  expect(remoteB.cards).toEqual([
    { issueId: "1", lane: "in_progress" },
    { issueId: "2", lane: "done" },
  ]);
});
