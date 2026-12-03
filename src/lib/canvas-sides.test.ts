import { describe, expect, test } from "bun:test";
import { DEFAULT_CANVAS_CARD_SIDES, type CanvasCardSides } from "../../shared/canvas-sides";
import { arrowSides, closestSide, sidePoint, sidesWithRole } from "./canvas-sides";

const card = (x: number, y: number) => ({ x, y, width: 260, height: 200 });
const all = (role: "dependencies" | "dependents"): CanvasCardSides => ({ top: role, right: role, bottom: role, left: role });
const vertical: CanvasCardSides = { top: "dependents", bottom: "dependencies" };

describe("arrow sides", () => {
  test("default cards keep today's right-to-left arrows wherever the prerequisite is", () => {
    for (const target of [card(500, 0), card(-500, 0), card(0, 600), card(0, -600)])
      expect(arrowSides(card(0, 0), DEFAULT_CANVAS_CARD_SIDES, target, DEFAULT_CANVAS_CARD_SIDES)).toEqual({ source: "right", target: "left" });
  });
  test("configured sides are used, and with several the closest pair wins", () => {
    expect(arrowSides(card(0, 0), vertical, card(0, 500), vertical)).toEqual({ source: "bottom", target: "top" });
    const both: CanvasCardSides = { right: "dependencies", bottom: "dependencies", left: "dependents", top: "dependents" };
    expect(arrowSides(card(0, 0), both, card(500, 0), both)).toEqual({ source: "right", target: "left" });
    expect(arrowSides(card(0, 0), both, card(0, 500), both)).toEqual({ source: "bottom", target: "top" });
    // Of two opposite sides, the one toward the other card is used.
    expect(arrowSides(card(0, 0), { top: "dependencies", bottom: "dependencies" }, card(0, 260), DEFAULT_CANVAS_CARD_SIDES).source).toBe("bottom");
    expect(arrowSides(card(0, 260), { top: "dependencies", bottom: "dependencies" }, card(0, 0), DEFAULT_CANVAS_CARD_SIDES).source).toBe("top");
  });
  test("a card without a side of the needed kind still shows its arrows at the closest side", () => {
    expect(arrowSides(card(0, 0), all("dependents"), card(0, 500), DEFAULT_CANVAS_CARD_SIDES)).toEqual({ source: "bottom", target: "left" });
    expect(arrowSides(card(0, 0), all("dependents"), card(-600, 0), DEFAULT_CANVAS_CARD_SIDES)).toEqual({ source: "left", target: "left" });
    expect(arrowSides(card(0, 0), DEFAULT_CANVAS_CARD_SIDES, card(0, 500), all("dependencies")).target).toBe("top");
    expect(arrowSides(card(0, 0), {}, card(600, 0), {})).toEqual({ source: "right", target: "left" });
  });
  test("ties keep side order and degenerate geometry stays deterministic", () => {
    const sides: CanvasCardSides = { left: "dependencies", right: "dependencies" };
    expect(arrowSides(card(0, 0), sides, card(0, 600), { left: "dependents", right: "dependents" })).toEqual({ source: "right", target: "right" });
    expect(arrowSides(card(0, 0), DEFAULT_CANVAS_CARD_SIDES, { x: NaN, y: 0, width: 260, height: 200 }, DEFAULT_CANVAS_CARD_SIDES)).toEqual({ source: "right", target: "left" });
  });
});

describe("drop target side", () => {
  const target = card(0, 0), sides = sidesWithRole({ top: "dependents", left: "dependents", right: "dependencies" }, "dependents");
  test("is the target's incoming side closest to where the arrow starts", () => {
    expect(sides).toEqual(["top", "left"]);
    expect(closestSide(sidePoint(card(0, -500), "bottom"), "bottom", target, sides)).toBe("top");
    expect(closestSide(sidePoint(card(-600, 0), "right"), "right", target, sides)).toBe("left");
    expect(closestSide(sidePoint(card(600, 0), "right"), "right", target, sides)).toBe("top");
  });
  test("is missing when the card has no incoming side", () => {
    expect(closestSide({ x: 0, y: 0 }, "right", target, [])).toBeUndefined();
  });
});
