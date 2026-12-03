import { expect, test } from "bun:test";
import { addCanvasRoots, removeCanvasIssues } from "./canvas-membership";

const canvas = { rootIds: ["1", "2"], hiddenIds: ["3", "4"], positions: { "1": { x: 1, y: 2 } }, revision: 7 };

test("adding makes explicit roots once, restores hidden cards and keeps other state", () => {
  expect(addCanvasRoots(canvas, ["3", "2", "5", "5"])).toEqual({ ...canvas, rootIds: ["1", "2", "3", "5"], hiddenIds: ["4"] });
  expect(canvas.rootIds).toEqual(["1", "2"]); // Inputs are never mutated.
});

test("removing drops roots and hides cards once, keeping positions for restoration", () => {
  expect(removeCanvasIssues(canvas, ["2", "4", "6", "6"])).toEqual({ ...canvas, rootIds: ["1"], hiddenIds: ["3", "4", "2", "6"] });
  expect(addCanvasRoots(removeCanvasIssues(canvas, ["1"]), ["1"])).toEqual({ ...canvas, rootIds: ["2", "1"] });
});
