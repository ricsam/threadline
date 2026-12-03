import { describe, expect, test } from "bun:test";
import type { Issue } from "../../shared/types";
import type { CanvasCardSides } from "../../shared/canvas-sides";
import { autoOrganizeCanvas, canvasFlow, placeNewCanvasNodes, canvasPositions, type CanvasNodeSize, type CanvasResponse, type CanvasState } from "./dependency-canvas";
const issue = (id: string) => ({ id } as Issue);
function graph(): CanvasResponse {
  return { canvas: { rootIds: ["a"], hiddenIds: [], positions: {}, revision: 0 }, issues: [issue("a"), issue("b"), issue("c")], edges: [{ source: "a", target: "b" }, { source: "b", target: "c" }] };
}
const measured = (data: CanvasResponse): Record<string, CanvasNodeSize> => Object.fromEntries(data.issues.map((node, i) => [node.id, { width: 200 + i * 23, height: 120 + (i % 3) * 170 }]));
function assertNoOverlap(positions: CanvasState["positions"], sizes: Record<string, CanvasNodeSize>, gap = 0) {
  const ids = Object.keys(sizes);
  for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) {
    const p = positions[a]!, q = positions[b]!, s = sizes[a]!, t = sizes[b]!;
    expect(p.x + s.width + gap <= q.x || q.x + t.width + gap <= p.x || p.y + s.height + gap <= q.y || q.y + t.height + gap <= p.y).toBe(true);
  }
}
describe("canvas initial layout", () => {
  test("lays out the full chain toward prerequisites", () => {
    const positions = canvasPositions(graph());
    expect(positions.a!.x).toBeLessThan(positions.b!.x);
    expect(positions.b!.x).toBeLessThan(positions.c!.x);
    expect(positions).toEqual(canvasPositions(graph()));
  });
  test("preserves manually saved positions without mutating input", () => {
    const data = graph();
    data.canvas.positions.b = { x: -123, y: 512 };
    expect(canvasPositions(data).b).toEqual({ x: -123, y: 512 });
    expect(Object.keys(data.canvas.positions)).toEqual(["b"]);
  });
  test("cycles and shared prerequisites terminate with one position per issue", () => {
    const data = graph();
    data.canvas.rootIds.push("c");
    data.edges.push({ source: "c", target: "a" });
    const positions = canvasPositions(data);
    expect(Object.keys(positions).sort()).toEqual(["a", "b", "c"]);
    expect(Object.values(positions).every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });
});

describe("canvas auto-organize", () => {
  test("replaces saved visible positions, preserving hidden coordinates and input", () => {
    const data = graph();
    data.canvas.positions = { a: { x: -100, y: 900 }, hidden: { x: 123, y: 456 } };
    data.canvas.hiddenIds = ["hidden"];
    const before = structuredClone(data);
    const result = autoOrganizeCanvas(data, measured(data));
    expect(result.a).not.toEqual(data.canvas.positions.a);
    expect(result.hidden).toEqual(data.canvas.positions.hidden);
    expect(data).toEqual(before);
    expect(canvasPositions(data).a).toEqual(data.canvas.positions.a);
  });
  test("full variable-size graph, shared prerequisites, cycles and disconnected cards", () => {
    const data = graph();
    data.issues = "abcdefghijk".split("").map(issue);
    data.edges.push({ source: "a", target: "c" }, { source: "a", target: "d" }, { source: "d", target: "e" },
      { source: "e", target: "c" }, { source: "c", target: "a" }, { source: "f", target: "g" }, { source: "g", target: "f" },
      { source: "h", target: "h" }, { source: "missing", target: "a" });
    const sizes = measured(data), positions = autoOrganizeCanvas(data, sizes);
    expect(Object.keys(positions).sort()).toEqual(data.issues.map(node => node.id).sort());
    assertNoOverlap(positions, sizes);
    expect(positions).toEqual(autoOrganizeCanvas({ ...data, issues: [...data.issues].reverse(), edges: [...data.edges].reverse() }, sizes));
  });
  test("ranks all DAG prerequisites after every dependent", () => {
    const data = graph();
    data.issues.push(issue("d"));
    data.edges.push({ source: "a", target: "c" }, { source: "d", target: "c" });
    const positions = autoOrganizeCanvas(data, measured(data));
    for (const { source, target } of data.edges) expect(positions[source]!.x).toBeLessThan(positions[target]!.x);
  });
  test("empty and explicitly hidden nodes are safe; invalid dimensions use finite defaults", () => {
    const data = graph();
    data.canvas.hiddenIds = ["b"];
    const positions = autoOrganizeCanvas(data, { a: { width: NaN, height: -1 } });
    expect(Object.keys(positions).sort()).toEqual(["a", "c"]);
    expect(Object.values(positions).every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    expect(autoOrganizeCanvas({ ...data, issues: [] }, {})).toEqual({});
  });
});

describe("measured placement of new cards", () => {
  test("long titles and occupied suggestions do not overlap; existing positions stay immutable", () => {
    const data = graph();
    data.canvas.positions = { a: { x: 420, y: -500 }, b: { x: 420, y: -500 }, c: { x: 1000, y: -700 }, hidden: { x: 8, y: 9 } };
    const sizes = { a: { width: 420, height: 1100 }, b: { width: 340, height: 1450 }, c: { width: 440, height: 1400 } };
    const before = structuredClone(data);
    const result = placeNewCanvasNodes(data, sizes, ["b"]);
    expect(result.a).toEqual(before.canvas.positions.a);
    expect(result.c).toEqual(before.canvas.positions.c);
    expect(result.hidden).toEqual(before.canvas.positions.hidden);
    expect(data).toEqual(before);
    assertNoOverlap(result, sizes, 72);
  });
  test("places near a manually positioned dependent rather than the origin", () => {
    const data = graph();
    data.issues = [issue("a"), issue("b")];
    data.canvas.positions = { a: { x: 5000, y: 7000 } };
    const sizes = { a: { width: 300, height: 400 }, b: { width: 300, height: 200 } };
    const result = placeNewCanvasNodes(data, sizes, ["b"]);
    expect(result.b).toEqual({ x: 5460, y: 7100 });
    expect(result.a).toEqual(data.canvas.positions.a);
  });
  test("places a new dependent to the left of its existing prerequisite", () => {
    const data = graph();
    data.issues = [issue("a"), issue("b")];
    data.canvas.positions = { b: { x: 5000, y: 7000 } };
    const sizes = { a: { width: 300, height: 400 }, b: { width: 300, height: 200 } };
    expect(placeNewCanvasNodes(data, sizes, ["a"]).a).toEqual({ x: 4540, y: 6900 });
  });
  test("multiple adds, shared prerequisites, cycles and input order are deterministic", () => {
    const data = graph();
    data.issues = "abcdef".split("").map(issue);
    data.canvas.positions = { a: { x: -900, y: 55 } };
    data.edges.push({ source: "c", target: "a" }, { source: "a", target: "d" }, { source: "d", target: "b" }, { source: "e", target: "f" });
    const sizes = measured(data), newIds = ["b", "c", "d", "e", "f"];
    const positions = placeNewCanvasNodes(data, sizes, newIds);
    assertNoOverlap(positions, sizes, 72);
    expect(positions.a).toEqual(data.canvas.positions.a);
    expect(positions).toEqual(placeNewCanvasNodes({ ...data, issues: [...data.issues].reverse(), edges: [...data.edges].reverse() }, sizes, [...newIds].reverse()));
    const next = { ...data, issues: [...data.issues, issue("g")], canvas: { ...data.canvas, positions }, edges: [...data.edges, { source: "a", target: "g" }] };
    const nextSizes = { ...sizes, g: { width: 290, height: 900 } };
    const added = placeNewCanvasNodes(next, nextSizes, ["g"]);
    for (const id of Object.keys(positions)) expect(added[id]).toEqual(positions[id]);
    assertNoOverlap(added, nextSizes, 72);
  });
  test("ignores hidden/unknown new IDs and no-op placement preserves all coordinates", () => {
    const data = graph();
    data.canvas.hiddenIds = ["b"];
    data.canvas.positions = { a: { x: 1, y: 2 }, b: { x: 1, y: 2 }, c: { x: 1, y: 2 } };
    expect(placeNewCanvasNodes(data, measured(data), ["b", "missing"])).toEqual(data.canvas.positions);
    expect(placeNewCanvasNodes(data, measured(data), [])).toEqual(data.canvas.positions);
  });
});

describe("layout follows the arrow direction", () => {
  const down: CanvasCardSides = { top: "dependents", bottom: "dependencies" }, up: CanvasCardSides = { bottom: "dependents", top: "dependencies" };
  const left: CanvasCardSides = { right: "dependents", left: "dependencies" };
  const pointing = (data: CanvasResponse, sides: CanvasCardSides, ids = data.issues.map(node => node.id)) =>
    ({ ...data, canvas: { ...data.canvas, sides: Object.fromEntries(ids.map(id => [id, sides])) } });
  test("the direction most visible cards' arrows point decides; default cards point right", () => {
    const data = graph();
    expect(canvasFlow(data)).toBe("right");
    expect(canvasFlow(pointing(data, down, ["a", "b"]))).toBe("down");
    expect(canvasFlow(pointing(data, down, ["a"]))).toBe("right");
    // A single Blocks side counts as pointing away from it; ambiguous cards do not count.
    expect(canvasFlow(pointing(data, { top: "dependents", left: "dependencies", right: "dependencies" }))).toBe("down");
    expect(canvasFlow(pointing(data, { left: "dependencies", right: "dependencies" }))).toBe("right");
    expect(canvasFlow(pointing(data, left, ["a", "b"]))).toBe("left");
    expect(canvasFlow({ ...pointing(data, up, ["a", "b"]), canvas: { ...pointing(data, up, ["a", "b"]).canvas, hiddenIds: ["a"] } })).toBe("right");
    // Ties keep the order right, down, left, up.
    expect(canvasFlow({ ...data, canvas: { ...data.canvas, sides: { a: down, b: {} } } })).toBe("right");
    expect(canvasFlow({ ...data, canvas: { ...data.canvas, sides: { a: down, b: left, c: up } } })).toBe("down");
    expect(canvasFlow({ ...data, canvas: { ...data.canvas, sides: { a: up, b: left, c: {} } } })).toBe("left");
  });
  test("auto-organize lays out prerequisites after their dependents along the arrows", () => {
    const data = graph();
    data.issues.push(issue("d"));
    data.edges.push({ source: "a", target: "c" }, { source: "d", target: "c" });
    const sizes = measured(data);
    const expectations: [CanvasCardSides, (p: Point, q: Point) => boolean][] = [
      [down, (p, q) => p.y < q.y], [left, (p, q) => p.x > q.x], [up, (p, q) => p.y > q.y],
    ];
    for (const [sides, before] of expectations) {
      const positions = autoOrganizeCanvas(pointing(data, sides), sizes);
      for (const { source, target } of data.edges) expect(before(positions[source]!, positions[target]!)).toBe(true);
      assertNoOverlap(positions, sizes, 1);
    }
    // Layers keep their spacing: in a downward flow, b starts 160px below a.
    const positions = autoOrganizeCanvas(pointing(data, down), sizes);
    expect(positions.b!.y - (positions.a!.y + sizes.a!.height)).toBeGreaterThanOrEqual(160);
  });
  test("new cards are placed after their dependent or before their prerequisite along the arrows", () => {
    const data = graph();
    data.issues = [issue("a"), issue("b")];
    data.edges = [{ source: "a", target: "b" }];
    const sizes = { a: { width: 300, height: 400 }, b: { width: 300, height: 200 } };
    const withA = { ...data, canvas: { ...data.canvas, positions: { a: { x: 5000, y: 7000 } } } };
    expect(placeNewCanvasNodes(pointing(withA, down), sizes, ["b"]).b).toEqual({ x: 5000, y: 7560 });
    expect(placeNewCanvasNodes(pointing(withA, left), sizes, ["b"]).b).toEqual({ x: 4540, y: 7100 });
    expect(placeNewCanvasNodes(pointing(withA, up), sizes, ["b"]).b).toEqual({ x: 5000, y: 6640 });
    const withB = { ...data, canvas: { ...data.canvas, positions: { b: { x: 5000, y: 7000 } } } };
    expect(placeNewCanvasNodes(pointing(withB, down), sizes, ["a"]).a).toEqual({ x: 5000, y: 6440 });
    expect(placeNewCanvasNodes(pointing(withB, up), sizes, ["a"]).a).toEqual({ x: 5000, y: 7360 });
  });
  test("vertical placement of many cards slides across the arrows without overlap and is deterministic", () => {
    const data = graph();
    data.issues = "abcdef".split("").map(issue);
    data.canvas.positions = { a: { x: -900, y: 55 } };
    data.edges.push({ source: "c", target: "a" }, { source: "a", target: "d" }, { source: "d", target: "b" }, { source: "e", target: "f" });
    const sizes = measured(data), newIds = ["b", "c", "d", "e", "f"], flowing = pointing(data, down);
    const positions = placeNewCanvasNodes(flowing, sizes, newIds);
    assertNoOverlap(positions, sizes, 72);
    expect(positions.a).toEqual(data.canvas.positions.a);
    expect(positions).toEqual(placeNewCanvasNodes({ ...flowing, issues: [...flowing.issues].reverse(), edges: [...flowing.edges].reverse() }, sizes, [...newIds].reverse()));
  });
});
type Point = CanvasState["positions"][string];
