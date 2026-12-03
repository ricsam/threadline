import { describe, expect, test } from "bun:test";
import { MENU_GAP, MENU_MAX_HEIGHT, MENU_MIN_HEIGHT, placeMenu, tokenBox } from "./autocomplete-placement";

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height });
const bounds = { left: 8, top: 8, right: 1272, bottom: 792 };
const token = { left: 300, top: 200, bottom: 220 };

describe("autocomplete token box", () => {
  test("uses the token's start and line on a single line", () => {
    expect(tokenBox([rect(300, 200, 40, 20)])).toEqual({ left: 300, top: 200, bottom: 220 });
  });
  test("aligns a wrapped token with the caret's line but avoids covering its first line", () => {
    // "@Ryan" at the end of one line and "Hill" wrapped onto the next.
    expect(tokenBox([rect(600, 200, 50, 20), rect(20, 225, 30, 20)])).toEqual({ left: 20, top: 200, bottom: 245 });
  });
  test("merges chip boxes and text boxes on the same line", () => {
    expect(tokenBox([rect(300, 199, 40, 22), rect(340, 200, 10, 20)])).toEqual({ left: 300, top: 199, bottom: 221 });
  });
  test("ignores empty boxes and reports nothing to anchor to", () => {
    expect(tokenBox([rect(0, 0, 0, 0)])).toBeNull();
    expect(tokenBox([])).toBeNull();
  });
});

describe("autocomplete menu placement", () => {
  test("opens right under the token, at its start", () => {
    expect(placeMenu({ token, bounds, width: 340, contentHeight: 150 }))
      .toEqual({ side: "below", top: 220 + MENU_GAP, left: 300, maxHeight: MENU_MAX_HEIGHT });
  });
  test("opens above a token near the bottom, with its bottom edge at the token", () => {
    const low = { left: 300, top: 700, bottom: 720 };
    const placement = placeMenu({ token: low, bounds, width: 340, contentHeight: 150 });
    expect(placement.side).toBe("above");
    expect(placement.top + 150).toBe(700 - MENU_GAP);
  });
  test("prefers below whenever a full-size menu fits there", () => {
    const middle = { left: 300, top: 400, bottom: 420 };
    expect(placeMenu({ token: middle, bounds, width: 340, contentHeight: 40 }).side).toBe("below");
  });
  test("keeps its side while results filter, grow or load", () => {
    // Little room below: a short list would fit, but a full one would not.
    const nearBottom = { left: 300, top: 600, bottom: 620 };
    const first = placeMenu({ token: nearBottom, bounds, width: 340, contentHeight: 40 });
    expect(first.side).toBe("above");
    for (const contentHeight of [40, 400, 90, 0]) {
      const next = placeMenu({ token: nearBottom, bounds, width: 340, contentHeight, side: first.side });
      expect(next.side).toBe("above");
      expect(next.top + Math.min(contentHeight, next.maxHeight)).toBe(600 - MENU_GAP);
    }
    // A menu below keeps its full height as its results grow.
    const below = placeMenu({ token, bounds, width: 340, contentHeight: 400, side: "below" });
    expect(below).toEqual({ side: "below", top: 224, left: 300, maxHeight: MENU_MAX_HEIGHT });
  });
  test("changes side only once the token moves where the menu no longer fits", () => {
    const moved = { left: 300, top: 740, bottom: 760 };
    expect(placeMenu({ token: moved, bounds, width: 340, contentHeight: 200, side: "below" }).side).toBe("above");
    // A menu that still fits keeps its side.
    expect(placeMenu({ token: { left: 300, top: 500, bottom: 520 }, bounds, width: 340, contentHeight: 200, side: "below" }).side).toBe("below");
  });
  test("stays within the visible viewport horizontally", () => {
    expect(placeMenu({ token: { ...token, left: 1200 }, bounds, width: 340, contentHeight: 100 }).left).toBe(1272 - 340);
    expect(placeMenu({ token: { ...token, left: 2 }, bounds, width: 340, contentHeight: 100 }).left).toBe(8);
  });
  test("limits its height on short viewports such as a phone with the keyboard open", () => {
    const phone = { left: 8, top: 8, right: 382, bottom: 352 };
    const placement = placeMenu({ token: { left: 40, top: 60, bottom: 80 }, bounds: phone, width: 340, contentHeight: 600 });
    expect(placement.side).toBe("below");
    expect(placement.maxHeight).toBeCloseTo((352 - 8) * 0.45);
    expect(placement.top + placement.maxHeight).toBeLessThanOrEqual(phone.bottom);
  });
  test("never shrinks below a usable height and stays on screen when cramped", () => {
    const tiny = { left: 8, top: 8, right: 382, bottom: 160 };
    const placement = placeMenu({ token: { left: 40, top: 70, bottom: 90 }, bounds: tiny, width: 340, contentHeight: 300 });
    expect(placement.maxHeight).toBe(MENU_MIN_HEIGHT);
    expect(placement.top).toBeGreaterThanOrEqual(tiny.top);
    expect(placement.top + MENU_MIN_HEIGHT).toBeLessThanOrEqual(tiny.bottom);
  });
});
