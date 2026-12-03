/** Viewport rectangle in CSS pixels. */
export type Box = { left: number; top: number; right: number; bottom: number };
/** An autocomplete token (`@`, `#` or `!` plus its query) as drawn on screen:
 * the start and bottom of the caret's line, and the top of its first line. */
export type TokenBox = { left: number; top: number; bottom: number };
export type MenuSide = "below" | "above";
export type MenuPlacement = { side: MenuSide; top: number; left: number; maxHeight: number };

/** Space between the token and the menu. */
export const MENU_GAP = 4;
/** Largest menu height; short viewports get less (see placeMenu). */
export const MENU_MAX_HEIGHT = 280;
/** A menu never shrinks below this, even when it must overlap the token. */
export const MENU_MIN_HEIGHT = 96;

type ClientRect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

/** Reduce a token's client rects (one or more per wrapped line) to its anchor.
 * The menu aligns with the token's start on the caret's line, so a token that
 * wraps keeps the menu under the text being typed. */
export function tokenBox(rects: ArrayLike<ClientRect>): TokenBox | null {
  const boxes = Array.from(rects).filter(rect => rect.width > 0 || rect.height > 0);
  if (!boxes.length) return null;
  const lastTop = Math.max(...boxes.map(rect => rect.top));
  // Rects of the last line all extend below its top; earlier lines end above it.
  const line = boxes.filter(rect => rect.bottom > lastTop + 1);
  return {
    left: Math.min(...line.map(rect => rect.left)),
    top: Math.min(...boxes.map(rect => rect.top)),
    bottom: Math.max(...line.map(rect => rect.bottom)),
  };
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/**
 * Place a menu of `width` × `contentHeight` (its unconstrained height) next to
 * `token`, inside the visible `bounds`. A new menu opens below the token when a
 * full-size menu fits there, otherwise on the side with more room. Pass the
 * previous `side` while the same token is being edited: the menu then keeps its
 * side as its results filter, grow or load, and switches only when the token has
 * moved so far that the menu no longer fits where the other side has more room.
 */
export function placeMenu({ token, bounds, width, contentHeight, side: previous }: {
  token: TokenBox;
  bounds: Box;
  width: number;
  contentHeight: number;
  side?: MenuSide;
}): MenuPlacement {
  // Keep the text being typed and its surroundings visible on short screens,
  // such as a phone with its keyboard open.
  const limit = Math.min(MENU_MAX_HEIGHT, Math.max(MENU_MIN_HEIGHT, (bounds.bottom - bounds.top) * 0.45));
  const room: Record<MenuSide, number> = {
    below: bounds.bottom - token.bottom - MENU_GAP,
    above: token.top - MENU_GAP - bounds.top,
  };
  let side: MenuSide = previous ?? (room.below >= limit || room.below >= room.above ? "below" : "above");
  const other: MenuSide = side === "below" ? "above" : "below";
  if (previous && room[side] < Math.min(contentHeight, limit) && room[other] > room[side]) side = other;
  const maxHeight = clamp(room[side], MENU_MIN_HEIGHT, limit);
  const height = Math.min(contentHeight, maxHeight);
  // Above the token, the menu's bottom edge stays next to it as results change.
  const top = side === "below" ? token.bottom + MENU_GAP : token.top - MENU_GAP - height;
  return {
    side,
    maxHeight,
    top: clamp(top, bounds.top, bounds.bottom - height),
    left: clamp(token.left, bounds.left, bounds.right - width),
  };
}
