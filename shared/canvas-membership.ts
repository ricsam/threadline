/** Canvas membership edits shared by the browser canvas, the CLI and MCP tools, so
 * every client means exactly the same thing by adding or removing an issue card.
 * Positions and the revision are retained; the server filters and merges. */
export interface CanvasMembership {
  rootIds: string[];
  hiddenIds: string[];
}
/** Saved-state limits enforced by the canvas API. */
export const CANVAS_ROOT_LIMIT = 100;
export const CANVAS_ISSUE_LIMIT = 1000;

/** Each issue becomes an explicit root; adding a removed (hidden) issue restores
 * its card. Existing roots keep their order and are never duplicated. */
export function addCanvasRoots<T extends CanvasMembership>(canvas: T, ids: readonly string[]): T {
  const added = new Set(ids);
  return { ...canvas, rootIds: [...new Set([...canvas.rootIds, ...ids])], hiddenIds: canvas.hiddenIds.filter(id => !added.has(id)) };
}

/** Remove issues from the roots and hide their cards. Removing a root also drops
 * branches no longer reached from another root; issues and dependencies never change. */
export function removeCanvasIssues<T extends CanvasMembership>(canvas: T, ids: readonly string[]): T {
  const removed = new Set(ids);
  return { ...canvas, rootIds: canvas.rootIds.filter(id => !removed.has(id)), hiddenIds: [...new Set([...canvas.hiddenIds, ...ids])] };
}
