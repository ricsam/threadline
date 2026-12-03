import type { BoardLane, BoardLaneAction, BoardProjectSync, BoardProjectSyncConfig } from "./types";

export const MAX_BOARD_SYNC_PROJECTS = 30;

/** Suggested mapping for a new source: each source lane whose current name is unique
 * among the source lanes and matches exactly one destination lane name. */
export function exactLaneMapping(sourceLanes: readonly BoardLane[], destinationLanes: readonly BoardLane[]): Record<string, string> {
  return Object.fromEntries(sourceLanes.flatMap(sourceLane => {
    const matches = destinationLanes.filter(lane => lane.label === sourceLane.label);
    const uniqueSource = sourceLanes.filter(lane => lane.label === sourceLane.label).length === 1;
    return uniqueSource && matches.length === 1 ? [[sourceLane.value, matches[0]!.value]] : [];
  }));
}

/** Read legacy single-source and ordered multi-source configurations uniformly. */
export function boardProjectSyncs(value: BoardProjectSyncConfig | undefined): BoardProjectSync[] {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}

/** Retain the saved wire shape, including legacy objects and explicit empty arrays. */
export function mapBoardProjectSyncs(
  value: BoardProjectSyncConfig | undefined,
  map: (sync: BoardProjectSync) => BoardProjectSync,
): BoardProjectSyncConfig {
  return value == null ? null : Array.isArray(value) ? value.map(map) : map(value);
}

/** Saved lanes that mirror project-board lanes, each with the project lane it mirrors per
 * source project (saved lane → project ID → project lane value).
 *
 * A lane is mirrored when at least one sync source maps a lane into it and no source maps
 * more than one of its lanes into it: it corresponds 1:1 to one lane of every contributing
 * project. Adding or moving a card into a mirrored lane also moves the issue to its own
 * project's mapped lane on that project board, best effort, so the next pull keeps the move.
 * Different projects may contribute different lanes. A lane that receives several lanes of
 * one project (or none) is not mirrored: such special lanes may use project-move triggers.
 * The classification only reads the saved mapping, never access rights or whether a source
 * lane still exists, so every viewer and the server agree on it. */
export function mirroredLanes(value: BoardProjectSyncConfig | undefined): Map<string, Map<string, string>> {
  const contributions = new Map<string, Map<string, string[]>>();
  for (const sync of boardProjectSyncs(value)) {
    for (const [source, destination] of Object.entries(sync.laneMapping)) {
      const byProject = contributions.get(destination) ?? new Map<string, string[]>();
      byProject.set(sync.projectId, [...(byProject.get(sync.projectId) ?? []), source]);
      contributions.set(destination, byProject);
    }
  }
  const mirrored = new Map<string, Map<string, string>>();
  for (const [destination, byProject] of contributions) {
    if ([...byProject.values()].every((lanes) => lanes.length === 1))
      mirrored.set(destination, new Map([...byProject].map(([projectId, lanes]) => [projectId, lanes[0]!])));
  }
  return mirrored;
}

/** Lane actions that move issues on project boards: Move on project boards, and Move related
 * issues with a project scope (which also moves the entering issues themselves). */
export function movesOnProjectBoards(action: BoardLaneAction): boolean {
  return action.type === "moveToProject" || action.type === "moveRelated" && action.scope !== "current";
}

export interface MirroredLaneConflict { lane: string; index: number; action: BoardLaneAction }
/** Project-board moves configured on mirrored lanes. A mirrored lane already decides where its
 * entering issues go on their project boards, so it cannot also have such an action. */
export function mirroredLaneConflicts(
  laneTriggers: Record<string, BoardLaneAction[]> | undefined,
  sync: BoardProjectSyncConfig | undefined,
): MirroredLaneConflict[] {
  const mirrored = mirroredLanes(sync);
  return Object.entries(laneTriggers ?? {}).flatMap(([lane, actions]) => mirrored.has(lane)
    ? actions.flatMap((action, index) => movesOnProjectBoards(action) ? [{ lane, index, action }] : [])
    : []);
}

export interface MirroredLaneTriggerChange { lane: string; before: BoardLaneAction; after: BoardLaneAction | null }
/** Supersede project-board moves on mirrored lanes: Move on project boards is removed, and Move
 * related issues keeps only its this-board part (related issues that enter a mirrored lane are
 * mirrored like any other card, and they still join the cohort of later actions). Applied to
 * staged editor changes, inherited configuration and older saved configuration. */
export function withoutMirroredProjectMoves(
  laneTriggers: Record<string, BoardLaneAction[]> | undefined,
  sync: BoardProjectSyncConfig | undefined,
): { laneTriggers: Record<string, BoardLaneAction[]>; changes: MirroredLaneTriggerChange[] } {
  const conflicts = mirroredLaneConflicts(laneTriggers, sync);
  if (!conflicts.length) return { laneTriggers: laneTriggers ?? {}, changes: [] };
  const next = { ...laneTriggers };
  const changes: MirroredLaneTriggerChange[] = [];
  for (const lane of new Set(conflicts.map((conflict) => conflict.lane))) {
    const actions = next[lane]!.flatMap((action): BoardLaneAction[] => {
      if (!movesOnProjectBoards(action)) return [action];
      const after: BoardLaneAction | null = action.type === "moveRelated"
        ? { type: "moveRelated", relation: action.relation, transitive: action.transitive, scope: "current" }
        : null;
      changes.push({ lane, before: action, after });
      return after ? [after] : [];
    });
    if (actions.length) next[lane] = actions;
    else delete next[lane];
  }
  return { laneTriggers: next, changes };
}
