import type { DependencyCanvasResponse, DependencyCanvasState } from "../../shared/issue-dependencies";
import { canvasCardSides, type CanvasSide } from "../../shared/canvas-sides";
import { sidesWithRole } from "./canvas-sides";
export type CanvasState = DependencyCanvasState;
export type CanvasResponse = DependencyCanvasResponse;
export interface CanvasNodeSize { width: number; height: number }

type Point = CanvasState["positions"][string];
const validSize = (size: CanvasNodeSize | undefined): size is CanvasNodeSize =>
  !!size && Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0;
const nodeSize = (sizes: Record<string, CanvasNodeSize>, id: string): CanvasNodeSize =>
  validSize(sizes[id]) ? sizes[id]! : { width: 260, height: 220 };

/** Where arrows point on a canvas, which is where prerequisites sit relative to the
 * issues that depend on them. */
export type CanvasFlow = "right" | "down" | "left" | "up";
const flowOfSide: Record<CanvasSide, CanvasFlow> = { right: "right", bottom: "down", left: "left", top: "up" };
const opposite: Record<CanvasSide, CanvasSide> = { top: "bottom", right: "left", bottom: "top", left: "right" };

/** The way most visible cards' arrows point, from their arrow sides: a card's only
 * "Depends on" side, or else the side opposite its only "Blocks" side; other cards do
 * not count. Default cards point right, and ties keep the order right, down, left, up. */
export function canvasFlow(data: CanvasResponse): CanvasFlow {
  const hidden = new Set(data.canvas.hiddenIds);
  const votes: Record<CanvasFlow, number> = { right: 0, down: 0, left: 0, up: 0 };
  for (const issue of data.issues) {
    if (hidden.has(issue.id)) continue;
    const sides = canvasCardSides(data.canvas.sides, issue.id);
    const out = sidesWithRole(sides, "dependencies"), into = sidesWithRole(sides, "dependents");
    const flow = out.length === 1 ? flowOfSide[out[0]!] : into.length === 1 ? flowOfSide[opposite[into[0]!]] : null;
    if (flow) votes[flow]++;
  }
  return (["down", "left", "up"] as const).reduce<CanvasFlow>((best, flow) => votes[flow] > votes[best] ? flow : best, "right");
}

/** Layouts are computed as if arrows pointed right: `main` runs along the arrows and
 * `cross` across them, both measured to a card's leading edge. A frame maps them to
 * canvas coordinates for each flow; for "right" it is the identity. */
function frame(flow: CanvasFlow) {
  const vertical = flow === "down" || flow === "up", reverse = flow === "left" || flow === "up";
  const along = (size: CanvasNodeSize) => vertical ? size.height : size.width;
  const across = (size: CanvasNodeSize) => vertical ? size.width : size.height;
  // `0 - x` rather than `-x`, so a zero coordinate is never -0.
  const flip = (main: number, size: CanvasNodeSize) => reverse ? 0 - (main + along(size)) : main;
  return {
    along, across,
    toCanvas: (main: number, cross: number, size: CanvasNodeSize): Point => {
      const position = flip(main, size);
      return vertical ? { x: cross, y: position } : { x: position, y: cross };
    },
    fromCanvas: (point: Point, size: CanvasNodeSize) => ({ main: flip(vertical ? point.y : point.x, size), cross: vertical ? point.x : point.y }),
  };
}

/** Re-layout every visible card, independently of saved coordinates, in layers along the
 * way most cards' arrows point (see `canvasFlow`). Kahn's ordering breaks cycles
 * deterministically instead of requiring an impossible strictly increasing cyclic layout. */
export function autoOrganizeCanvas(data: CanvasResponse, sizes: Record<string, CanvasNodeSize>): CanvasState["positions"] {
  const hidden = new Set(data.canvas.hiddenIds);
  const ids = [...new Set(data.issues.map(issue => issue.id).filter(id => !hidden.has(id)))].sort();
  const visible = new Set(ids);
  const parents = new Map(ids.map(id => [id, new Set<string>()]));
  for (const { source, target } of data.edges) {
    if (source === target || !visible.has(source) || !visible.has(target)) continue;
    parents.get(target)!.add(source);
  }
  const remaining = new Set(ids);
  const ranks = new Map<string, number>();
  while (remaining.size) {
    // If only cycles remain, cut the first node's incoming edges for ranking.
    const id = ids.find(id => remaining.has(id) && [...parents.get(id)!].every(parent => !remaining.has(parent)))
      ?? ids.find(id => remaining.has(id))!;
    const rank = Math.max(0, ...[...parents.get(id)!].filter(parent => ranks.has(parent)).map(parent => ranks.get(parent)! + 1));
    ranks.set(id, rank);
    remaining.delete(id);
  }
  const columns = new Map<number, string[]>();
  for (const id of ids) {
    const rank = ranks.get(id)!;
    columns.set(rank, [...(columns.get(rank) ?? []), id]);
  }
  const { along, across, toCanvas } = frame(canvasFlow(data));
  const positions = { ...data.canvas.positions };
  // Leading edge of each placed card across the arrows.
  const cross = new Map<string, number>();
  let main = 0;
  for (const [, column] of [...columns].sort(([a], [b]) => a - b)) {
    const center = (id: string) => {
      const preceding = [...parents.get(id)!].filter(parent => cross.has(parent));
      return preceding.length ? preceding.reduce((sum, parent) => sum + cross.get(parent)! + across(nodeSize(sizes, parent)) / 2, 0) / preceding.length : 0;
    };
    column.sort((a, b) => center(a) - center(b) || (a < b ? -1 : a > b ? 1 : 0));
    let offset = 0;
    for (const id of column) {
      positions[id] = toCanvas(main, offset, nodeSize(sizes, id));
      cross.set(id, offset);
      offset += across(nodeSize(sizes, id)) + 96;
    }
    main += Math.max(...column.map(id => along(nodeSize(sizes, id)))) + 160;
  }
  return positions;
}

/** Place only newly displayed cards after measurement. Existing/manual and hidden
 * saved coordinates are never changed. Try neighboring layers first, along the way
 * most cards' arrows point, then slide across them to the closest free interval;
 * measured sizes include long titles. This avoids card overlap, not Bezier edge
 * crossings or existing manual overlap. */
export function placeNewCanvasNodes(
  data: CanvasResponse,
  sizes: Record<string, CanvasNodeSize>,
  newIds: string[],
): CanvasState["positions"] {
  const positions = { ...data.canvas.positions };
  const hidden = new Set(data.canvas.hiddenIds);
  const visible = new Set(data.issues.filter(issue => !hidden.has(issue.id)).map(issue => issue.id));
  const pending = new Set(newIds.filter(id => visible.has(id)));
  if (!pending.size) return positions;
  const { along, across, toCanvas, fromCanvas } = frame(canvasFlow(data));
  const suggestions = autoOrganizeCanvas(data, sizes);
  // Work in the frame's `main`/`cross` coordinates, as if arrows pointed right.
  const at = (id: string) => fromCanvas(positions[id]!, nodeSize(sizes, id));
  const suggested = (id: string) => fromCanvas(suggestions[id]!, nodeSize(sizes, id));
  const ids = [...pending].sort((a, b) => suggested(a).main - suggested(b).main || suggested(a).cross - suggested(b).cross || (a < b ? -1 : a > b ? 1 : 0));
  const placed = new Set([...visible].filter(id => !pending.has(id) && positions[id]));
  const gap = 72;
  const edges = [...data.edges].sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : a.target < b.target ? -1 : a.target > b.target ? 1 : 0);
  for (const id of ids) {
    const size = nodeSize(sizes, id);
    const anchors: { main: number; cross: number }[] = [];
    for (const edge of edges) {
      if (edge.target === id && placed.has(edge.source)) {
        const p = at(edge.source), neighbor = nodeSize(sizes, edge.source);
        anchors.push({ main: p.main + along(neighbor) + 160, cross: p.cross + (across(neighbor) - across(size)) / 2 });
      } else if (edge.source === id && placed.has(edge.target)) {
        const p = at(edge.target), neighbor = nodeSize(sizes, edge.target);
        anchors.push({ main: p.main - along(size) - 160, cross: p.cross + (across(neighbor) - across(size)) / 2 });
      }
    }
    if (!anchors.length) anchors.push(suggested(id));
    let best: { main: number; cross: number } | undefined, bestDistance = Infinity;
    for (const anchor of anchors) {
      // At a fixed `main`, colliding cards exclude intervals of candidate leading-edge
      // `cross`. Merge them once; the closest endpoint of the containing interval is free.
      const intervals = [...placed].flatMap(other => {
        const p = at(other), s = nodeSize(sizes, other);
        return anchor.main < p.main + along(s) + gap && anchor.main + along(size) + gap > p.main
          ? [{ low: p.cross - across(size) - gap, high: p.cross + across(s) + gap }] : [];
      }).sort((a, b) => a.low - b.low || a.high - b.high);
      const merged: { low: number; high: number }[] = [];
      for (const interval of intervals) {
        const last = merged.at(-1);
        if (last && interval.low < last.high) last.high = Math.max(last.high, interval.high);
        else merged.push({ ...interval });
      }
      const collision = merged.find(interval => anchor.cross > interval.low && anchor.cross < interval.high);
      const cross = !collision ? anchor.cross : anchor.cross - collision.low < collision.high - anchor.cross ? collision.low : collision.high;
      const distance = Math.abs(cross - anchor.cross);
      if (distance < bestDistance) { best = { main: anchor.main, cross }; bestDistance = distance; }
    }
    positions[id] = toCanvas(best!.main, best!.cross, size);
    placed.add(id);
  }
  return positions;
}

/** Deterministic layered layout; visited nodes make cycles safe as well. */
export function canvasPositions(data: CanvasResponse): CanvasState["positions"] {
  const positions = { ...data.canvas.positions };
  const levels = new Map<string, number>();
  const visible = new Set(data.issues.map(issue => issue.id));
  const queue = data.canvas.rootIds.filter(id => visible.has(id)).map(id => ({ id, level: 0 }));
  const children = new Map<string, string[]>();
  for (const edge of data.edges) children.set(edge.source, [...(children.get(edge.source) ?? []), edge.target]);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { id, level } = queue[cursor]!;
    if (levels.has(id)) continue;
    levels.set(id, level);
    for (const target of children.get(id) ?? []) if (!levels.has(target)) queue.push({ id: target, level: level + 1 });
  }
  const rows = new Map<number, number>();
  for (const issue of data.issues) {
    const level = levels.get(issue.id) ?? 0;
    const row = rows.get(level) ?? 0;
    rows.set(level, row + 1);
    // Leave room for the card's project, tags, and plugin badges. Saved positions
    // remain untouched so refreshing never rearranges a user's canvas.
    positions[issue.id] ??= { x: level * 330, y: row * 300 };
  }
  return positions;
}
