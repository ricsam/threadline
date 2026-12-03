import { expect, test } from "bun:test";
import { DEFAULT_CANVAS_CARD_SIDES, canvasCardSides, changeCanvasSides, sameCanvasSides, type CanvasSidesByIssue } from "./canvas-sides";

test("cards without saved sides use the default; an empty entry means no sides", () => {
  const saved: CanvasSidesByIssue = { "1": { top: "dependents" }, "2": {} };
  expect(canvasCardSides(saved, "1")).toEqual({ top: "dependents" });
  expect(canvasCardSides(saved, "2")).toEqual({});
  expect(canvasCardSides(saved, "3")).toEqual(DEFAULT_CANVAS_CARD_SIDES);
  expect(canvasCardSides(undefined, "3")).toEqual({ right: "dependencies", left: "dependents" });
});

test("changes replace chosen sides, keep omitted ones and store only differences from the default", () => {
  const saved: CanvasSidesByIssue = { "1": { top: "dependents", bottom: "dependencies" }, "2": { left: "dependencies" } };
  const next = changeCanvasSides(saved, ["1", "2", "3"], { top: "dependents", left: "none" });
  expect(next).toEqual({
    "1": { top: "dependents", bottom: "dependencies" },
    "2": { top: "dependents" },
    // A default card keeps its right side and loses its left one.
    "3": { top: "dependents", right: "dependencies" },
  });
  expect(saved).toEqual({ "1": { top: "dependents", bottom: "dependencies" }, "2": { left: "dependencies" } });
  // Choosing the default again removes the entry; clearing every side keeps an empty one.
  expect(changeCanvasSides(next, ["3"], { top: "none", left: "dependents" })).toEqual({ "1": next["1"]!, "2": next["2"]! });
  expect(changeCanvasSides(next, ["3"], { top: "none" })["3"]).toEqual({ right: "dependencies" });
  expect(changeCanvasSides(next, ["1"], { top: "none", right: "none", bottom: "none", left: "none" })["1"]).toEqual({});
  // Four sides of the same kind are allowed.
  expect(changeCanvasSides(undefined, ["4"], { top: "dependencies", right: "dependencies", bottom: "dependencies", left: "dependencies" }))
    .toEqual({ "4": { top: "dependencies", right: "dependencies", bottom: "dependencies", left: "dependencies" } });
});

test("saved sides compare by their effective value", () => {
  expect(sameCanvasSides(undefined, {})).toBe(true);
  expect(sameCanvasSides({ "1": { right: "dependencies", left: "dependents" } }, {})).toBe(true);
  expect(sameCanvasSides({ "1": {} }, {})).toBe(false);
  expect(sameCanvasSides({ "1": { top: "dependents" } }, { "1": { top: "dependencies" } })).toBe(false);
  expect(sameCanvasSides({ "1": { top: "dependents" }, "2": { left: "dependencies" } }, { "2": { left: "dependencies" }, "1": { top: "dependents" } })).toBe(true);
});
