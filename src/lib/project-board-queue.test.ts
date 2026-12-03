import { expect, test } from "bun:test";
import type { BoardSettings } from "../../shared/types";
import {
  applyProjectBoardOperation,
  ProjectBoardQueue,
  projectBoardOpMayModifyIssues,
} from "./project-board-queue";

function board(cards: BoardSettings["cards"], laneTriggers: BoardSettings["laneTriggers"] = {}): BoardSettings {
  return {
    lanes: ["todo", "in_progress", "done"],
    customLanes: [],
    laneTriggers,
    cards,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("applyProjectBoardOperation projects reorders, moves, and removals without disturbing other lanes", () => {
  const initial = board([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "todo" },
    { issueId: "3", lane: "in_progress" },
    { issueId: "4", lane: "done" },
  ]);

  const reordered = applyProjectBoardOperation(initial, { kind: "reorder", ids: ["1"], lane: "in_progress", beforeIssueId: "3" });
  expect(reordered.cards.filter((c) => c.lane === "todo").map((c) => c.issueId)).toEqual(["2"]);
  expect(reordered.cards.filter((c) => c.lane === "in_progress").map((c) => c.issueId)).toEqual(["1", "3"]);
  expect(reordered.cards.filter((c) => c.lane === "done").map((c) => c.issueId)).toEqual(["4"]);

  const moved = applyProjectBoardOperation(reordered, { kind: "move", ids: ["2"], lane: "done" });
  expect(moved.cards.filter((c) => c.lane === "done").map((c) => c.issueId)).toEqual(["4", "2"]);

  const removed = applyProjectBoardOperation(moved, { kind: "remove", ids: ["3"] });
  expect(removed.cards.map((c) => c.issueId)).not.toContain("3");
});

test("projectBoardOpMayModifyIssues only returns true when entering a lane with triggers", () => {
  const noTriggers = board([{ issueId: "1", lane: "todo" }, { issueId: "2", lane: "done" }]);
  const withTrigger = board(
    [{ issueId: "1", lane: "done" }, { issueId: "2", lane: "done" }],
    { done: [{ type: "close" }] },
  );

  // Within-lane reorder never triggers.
  expect(projectBoardOpMayModifyIssues(withTrigger, withTrigger, { kind: "reorder", ids: ["1"], lane: "done", beforeIssueId: "2" })).toBe(false);
  // Removal never triggers.
  expect(projectBoardOpMayModifyIssues(withTrigger, noTriggers, { kind: "remove", ids: ["1"] })).toBe(false);
  // Cross-lane into triggerless lane does not trigger.
  expect(projectBoardOpMayModifyIssues(noTriggers, board([{ issueId: "1", lane: "in_progress" }, { issueId: "2", lane: "done" }]), { kind: "reorder", ids: ["1"], lane: "in_progress", beforeIssueId: null })).toBe(false);
  // Cross-lane into triggered lane (even if trigger was just discovered in server response) triggers.
  expect(projectBoardOpMayModifyIssues(noTriggers, withTrigger, { kind: "reorder", ids: ["1"], lane: "done", beforeIssueId: null })).toBe(true);
});

test("ProjectBoardQueue projects rapid sequential moves immediately, serializes writes, and preserves server additions", async () => {
  const initial = board([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "todo" },
    { issueId: "3", lane: "todo" },
  ]);
  const snapshots: BoardSettings[] = [];
  let drained = 0;
  const queue = new ProjectBoardQueue(
    initial,
    (projected) => snapshots.push(projected),
    () => { drained++; },
  );

  const call1 = deferred<BoardSettings>();
  const call2 = deferred<BoardSettings>();
  const started: string[] = [];

  // Move 1: card 1 -> in_progress
  queue.enqueue(
    { kind: "reorder", ids: ["1"], lane: "in_progress", beforeIssueId: null },
    async () => { started.push("op1"); return call1.promise; },
  );
  // Immediately, before move 1 returns, move 2: card 2 -> in_progress BEFORE card 1!
  queue.enqueue(
    { kind: "reorder", ids: ["2"], lane: "in_progress", beforeIssueId: "1" },
    async (confirmed) => {
      started.push("op2");
      // Server already confirmed op1 (including card 3 moved by a server trigger) before op2 starts.
      expect(confirmed.cards.filter((c) => c.lane === "in_progress").map((c) => c.issueId)).toEqual(["1", "3"]);
      return call2.promise;
    },
  );

  // Optimistic state already shows BOTH moves immediately, while only op1 is in flight!
  expect(started).toEqual(["op1"]);
  expect(snapshots.at(-1)!.cards.filter((c) => c.lane === "in_progress").map((c) => c.issueId)).toEqual(["2", "1"]);
  expect(queue.pending).toBe(true);

  // Server completes op1 and also moved related card 3 into in_progress.
  call1.resolve(board([
    { issueId: "2", lane: "todo" },
    { issueId: "1", lane: "in_progress" },
    { issueId: "3", lane: "in_progress" },
  ]));
  await new Promise((resolve) => setTimeout(resolve, 0));

  // op2 starts now, and projected view keeps server-added card 3 AND optimistic card 2 before card 1!
  expect(started).toEqual(["op1", "op2"]);
  expect(snapshots.at(-1)!.cards.filter((c) => c.lane === "in_progress").map((c) => c.issueId)).toEqual(["2", "1", "3"]);
  expect(drained).toBe(0);

  call2.resolve(board([
    { issueId: "2", lane: "in_progress" },
    { issueId: "1", lane: "in_progress" },
    { issueId: "3", lane: "in_progress" },
  ]));
  await queue.whenIdle();

  expect(queue.pending).toBe(false);
  expect(drained).toBe(1);
  expect(snapshots.at(-1)!.cards.map((c) => [c.issueId, c.lane])).toEqual([
    ["2", "in_progress"],
    ["1", "in_progress"],
    ["3", "in_progress"],
  ]);
});

test("ProjectBoardQueue rolls back a failed move while allowing subsequent independent moves to commit", async () => {
  const initial = board([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "todo" },
  ]);
  let latest = initial;
  const errors: string[] = [];
  const queue = new ProjectBoardQueue(initial, (projected) => { latest = projected; });

  const call1 = deferred<BoardSettings>();
  const call2 = deferred<BoardSettings>();

  queue.enqueue(
    { kind: "reorder", ids: ["1"], lane: "in_progress", beforeIssueId: null },
    () => call1.promise,
    { onError: (err) => errors.push((err as Error).message) },
  );
  queue.enqueue(
    { kind: "reorder", ids: ["2"], lane: "done", beforeIssueId: null },
    () => call2.promise,
  );

  // Both appear moved optimistically.
  expect(latest.cards.find((c) => c.issueId === "1")?.lane).toBe("in_progress");
  expect(latest.cards.find((c) => c.issueId === "2")?.lane).toBe("done");

  call1.reject(new Error("Forbidden"));
  await Promise.resolve();
  await Promise.resolve();

  // Card 1 snapped back to todo; card 2 stayed optimistically in done and now commits!
  expect(errors).toEqual(["Forbidden"]);
  expect(latest.cards.find((c) => c.issueId === "1")?.lane).toBe("todo");
  expect(latest.cards.find((c) => c.issueId === "2")?.lane).toBe("done");

  call2.resolve(board([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "done" },
  ]));
  await queue.whenIdle();

  expect(latest.cards).toEqual([
    { issueId: "1", lane: "todo" },
    { issueId: "2", lane: "done" },
  ]);
});
