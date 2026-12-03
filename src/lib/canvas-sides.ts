import { CANVAS_SIDES, type CanvasCardSides, type CanvasSide, type CanvasSideRole } from "../../shared/canvas-sides";

export interface CanvasPoint { x: number; y: number }
export interface CanvasRect extends CanvasPoint { width: number; height: number }

const normals: Record<CanvasSide, CanvasPoint> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
/** How far an arrow end is pushed out of its side before comparing distances, so a
 * side facing the other card beats a slightly closer one that faces away. */
const LEAD = 40;

/** The middle of a card side, where its connection point is drawn. */
export function sidePoint(rect: CanvasRect, side: CanvasSide): CanvasPoint {
  switch (side) {
    case "top": return { x: rect.x + rect.width / 2, y: rect.y };
    case "right": return { x: rect.x + rect.width, y: rect.y + rect.height / 2 };
    case "bottom": return { x: rect.x + rect.width / 2, y: rect.y + rect.height };
    case "left": return { x: rect.x, y: rect.y + rect.height / 2 };
  }
}
const lead = (point: CanvasPoint, side: CanvasSide): CanvasPoint => ({ x: point.x + normals[side].x * LEAD, y: point.y + normals[side].y * LEAD });
const distance = (a: CanvasPoint, b: CanvasPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** A card's sides with a role, in side order. */
export function sidesWithRole(sides: CanvasCardSides, role: CanvasSideRole): CanvasSide[] {
  return CANVAS_SIDES.filter(side => sides[side] === role);
}

/** Where an arrow leaves its dependent and enters its prerequisite: the closest pair of
 * the dependent's "Depends on" sides and the prerequisite's "Blocks" sides. A card
 * without a side of the needed kind uses all four, so every dependency stays visible.
 * Ties keep side order (top, right, bottom, left), so routes are deterministic. */
export function arrowSides(source: CanvasRect, sourceSides: CanvasCardSides, target: CanvasRect, targetSides: CanvasCardSides): { source: CanvasSide; target: CanvasSide } {
  const starts = sidesWithRole(sourceSides, "dependencies"), ends = sidesWithRole(targetSides, "dependents");
  let best = { source: starts[0] ?? "right", target: ends[0] ?? "left" } as { source: CanvasSide; target: CanvasSide }, bestDistance = Infinity;
  for (const start of starts.length ? starts : CANVAS_SIDES) {
    const from = lead(sidePoint(source, start), start);
    for (const end of ends.length ? ends : CANVAS_SIDES) {
      const span = distance(from, lead(sidePoint(target, end), end));
      if (span < bestDistance) { best = { source: start, target: end }; bestDistance = span; }
    }
  }
  return best;
}

/** The side, among `sides`, that an arrow starting at `from` on the `fromSide` of
 * another card would enter: the drop target while an arrow is being dragged. */
export function closestSide(from: CanvasPoint, fromSide: CanvasSide, rect: CanvasRect, sides: readonly CanvasSide[]): CanvasSide | undefined {
  const start = lead(from, fromSide);
  let best: CanvasSide | undefined, bestDistance = Infinity;
  for (const side of sides) {
    const span = distance(start, lead(sidePoint(rect, side), side));
    if (span < bestDistance) { best = side; bestDistance = span; }
  }
  return best;
}
