/** Arrow sides of dependency canvas cards, shared by the browser canvas and the canvas
 * API. Arrows point from a dependent issue to its prerequisite. On a card,
 * `dependencies` sides are where arrows to the issues it depends on start (shown as
 * "Depends on"), and `dependents` sides are where arrows from the issues it blocks end
 * (shown as "Blocks"). A side without a role shows no connection point. */
export const CANVAS_SIDES = ["top", "right", "bottom", "left"] as const;
export type CanvasSide = (typeof CANVAS_SIDES)[number];
export const CANVAS_SIDE_ROLES = ["dependencies", "dependents"] as const;
export type CanvasSideRole = (typeof CANVAS_SIDE_ROLES)[number];
/** One card's saved sides; omitted sides have no role. */
export type CanvasCardSides = Partial<Record<CanvasSide, CanvasSideRole>>;
/** Saved per canvas, keyed by internal issue ID. Cards without an entry use the default. */
export type CanvasSidesByIssue = Record<string, CanvasCardSides>;
/** A change for several cards at once: a role, "none" to clear the side, or omitted
 * to keep each card's current choice for that side. */
export type CanvasSideChanges = Partial<Record<CanvasSide, CanvasSideRole | "none">>;

/** Cards without saved sides: arrows leave on the right and arrive on the left. */
export const DEFAULT_CANVAS_CARD_SIDES: Readonly<CanvasCardSides> = Object.freeze({ right: "dependencies", left: "dependents" });

/** A card's effective sides. An empty saved entry means no side has a role. */
export function canvasCardSides(saved: Readonly<CanvasSidesByIssue> | undefined, id: string): CanvasCardSides {
  return saved?.[id] ?? DEFAULT_CANVAS_CARD_SIDES;
}

export function sameCanvasCardSides(left: CanvasCardSides, right: CanvasCardSides): boolean {
  return CANVAS_SIDES.every((side) => left[side] === right[side]);
}

/** Whether two saved maps give every card the same effective sides. */
export function sameCanvasSides(left: Readonly<CanvasSidesByIssue> | undefined, right: Readonly<CanvasSidesByIssue> | undefined): boolean {
  const ids = new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]);
  return [...ids].every((id) => sameCanvasCardSides(canvasCardSides(left, id), canvasCardSides(right, id)));
}

/** Apply one change to each card, keeping sides the change omits. Only choices that
 * differ from the default are stored, so resetting a card removes its entry. */
export function changeCanvasSides(saved: Readonly<CanvasSidesByIssue> | undefined, ids: readonly string[], changes: CanvasSideChanges): CanvasSidesByIssue {
  const next: CanvasSidesByIssue = { ...saved };
  for (const id of ids) {
    const current = canvasCardSides(saved, id), value: CanvasCardSides = {};
    for (const side of CANVAS_SIDES) {
      const role = changes[side] ?? current[side];
      if (role && role !== "none") value[side] = role;
    }
    if (sameCanvasCardSides(value, DEFAULT_CANVAS_CARD_SIDES)) delete next[id];
    else next[id] = value;
  }
  return next;
}
