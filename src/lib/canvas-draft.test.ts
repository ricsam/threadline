import { expect, test } from "bun:test";
import { sameCanvasDraft } from "./canvas-draft";
import type { CanvasState } from "./dependency-canvas";
const saved: CanvasState = { rootIds: ["1", "2"], hiddenIds: ["3", "4"], positions: { "1": { x: 0, y: 0 }, "2": { x: -15, y: 20 } }, revision: 1 };
test("draft equality ignores order and revision but detects membership and geometry edits", () => {
  expect(sameCanvasDraft(saved, { ...saved, revision: 2, rootIds: ["2", "1"], hiddenIds: ["4", "3"], positions: { "2": saved.positions["2"]!, "1": saved.positions["1"]! } })).toBe(true);
  expect(sameCanvasDraft(saved, { ...saved, rootIds: ["1"] })).toBe(false);
  expect(sameCanvasDraft(saved, { ...saved, hiddenIds: ["3"] })).toBe(false);
  expect(sameCanvasDraft(saved, { ...saved, positions: { ...saved.positions, "1": { x: 1, y: 0 } } })).toBe(false);
  expect(sameCanvasDraft(saved, { ...saved, positions: { "1": saved.positions["1"]! } })).toBe(false);
});
test("arrow sides are edits; a stored default equals no entry", () => {
  const sided: CanvasState = { ...saved, sides: { "1": { top: "dependents", bottom: "dependencies" } } };
  expect(sameCanvasDraft(saved, sided)).toBe(false);
  expect(sameCanvasDraft(sided, { ...sided, sides: { "1": { bottom: "dependencies", top: "dependents" } } })).toBe(true);
  expect(sameCanvasDraft(sided, { ...sided, sides: { "1": { top: "dependents" } } })).toBe(false);
  expect(sameCanvasDraft(saved, { ...saved, sides: { "2": { right: "dependencies", left: "dependents" } } })).toBe(true);
  expect(sameCanvasDraft(saved, { ...saved, sides: { "2": {} } })).toBe(false);
  expect(sameCanvasDraft({ ...saved, sides: {} }, saved)).toBe(true);
});
