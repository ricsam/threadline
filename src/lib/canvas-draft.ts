import type { CanvasState } from "./dependency-canvas";
import { sameCanvasSides } from "../../shared/canvas-sides";

/** Membership is unordered; revision and object insertion order aren't edits. Arrow
 * sides compare by their effective value, so a stored default equals no entry. */
export function sameCanvasDraft(left: CanvasState, right: CanvasState): boolean {
  const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));
  return sameIds(left.rootIds, right.rootIds) && sameIds(left.hiddenIds, right.hiddenIds)
    && Object.keys(left.positions).length === Object.keys(right.positions).length
    && Object.entries(left.positions).every(([id, point]) => point.x === right.positions[id]?.x && point.y === right.positions[id]?.y)
    && sameCanvasSides(left.sides, right.sides);
}
