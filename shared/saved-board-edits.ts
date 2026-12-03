import { LANES, type BoardCard, type BoardLane, type BoardLaneAction, type BoardSettings, type SavedBoard } from "./types";
import { mapBoardProjectSyncs, mirroredLanes, movesOnProjectBoards } from "./board-project-sync";
import { moveLaneTo, orderedLanes } from "./board";
import { isLaneName } from "./lane-names";
import { isLabel } from "./hashtag-matches";
import { ViewOperationError } from "./view-errors";

/** Saved board edits shared by the browser board, the CLI and MCP tools, so every
 * client means exactly the same thing by adding, moving or configuring lanes. */
export type PersonalBoardConfig = Pick<
  SavedBoard,
  | "name"
  | "filters"
  | "search"
  | "lanes"
  | "customLanes"
  | "laneLabels"
  | "laneTriggers"
  | "projectSync"
  | "cards"
  | "collapsedLanes"
  | "hiddenLanes"
>;
export function boardConfig(board: PersonalBoardConfig): PersonalBoardConfig {
  return {
    name: board.name,
    filters: board.filters,
    search: board.search,
    lanes: board.lanes,
    customLanes: board.customLanes,
    laneLabels: board.laneLabels || {},
    laneTriggers: board.laneTriggers || {},
    projectSync: board.projectSync || null,
    cards: board.cards,
    collapsedLanes: board.collapsedLanes,
    hiddenLanes: board.hiddenLanes,
  };
}
/** Deterministic JSON for comparisons: object key order is immaterial. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/** Saved cards are the complete membership; filters never add or remove cards. */
export function personalBoardCards(board: BoardSettings): BoardCard[] {
  return board.cards.map((card) => ({ ...card, lane: board.lanes.includes(card.lane) ? card.lane : board.lanes[0] }));
}

/** Move an explicitly ordered selection, preserving every unselected card. */
export function reorderPersonalCards(cards: BoardCard[], ids: string[], lane: string, beforeIssueId: string | null): BoardCard[] {
  const moving = new Set(ids);
  const members = new Map(cards.map(card => [card.issueId, card]));
  const selected = [...moving].flatMap(id => members.has(id) ? [{ ...members.get(id)!, lane }] : []);
  const remaining = cards.filter((card) => !moving.has(card.issueId));
  const index = beforeIssueId === null ? remaining.length : remaining.findIndex((card) => card.issueId === beforeIssueId && card.lane === lane);
  if (index < 0 || !selected.length) return cards;
  remaining.splice(index, 0, ...selected);
  return remaining;
}

/** Reorder saved members, preserving cards hidden by filters, search, or layout. */
export function movePersonalCards(board: BoardSettings,
  ids: string[], lane: string, beforeIssueId: string | null): BoardCard[] {
  return reorderPersonalCards(personalBoardCards(board), ids, lane, beforeIssueId);
}

/** Delete definitions and append only their saved cards to the fallback. */
export function configurePersonalLanes(board: PersonalBoardConfig,
  changes: Pick<BoardSettings, "lanes" | "customLanes" | "laneLabels" | "laneTriggers"> & Pick<SavedBoard, "projectSync"> & { deletedLanes: string[] },
): PersonalBoardConfig {
  if (!changes.lanes.length) return board;
  const { deletedLanes, ...config } = changes;
  const removed = new Set([
    ...deletedLanes,
    ...board.lanes.filter((lane) => !changes.lanes.includes(lane)),
    // Legacy inactive overrides already render in the fallback. Do not revive
    // them just because a default template is added back in this save.
    ...board.cards.filter((card) => !board.lanes.includes(card.lane)).map((card) => card.lane),
  ]);
  const cards = board.cards;
  const relocated = cards.filter((card) => removed.has(card.lane));
  return {
    ...board, ...config,
    laneTriggers: Object.fromEntries(Object.entries(config.laneTriggers ?? board.laneTriggers ?? {}).filter(([lane]) => !removed.has(lane))),
    projectSync: mapBoardProjectSyncs(config.projectSync === undefined ? board.projectSync : config.projectSync, sync => ({
      ...sync,
      laneMapping: Object.fromEntries(Object.entries(sync.laneMapping).filter(([, lane]) => !removed.has(lane))),
    })),
    cards: [...cards.filter((card) => !removed.has(card.lane)),
      ...relocated.map((card) => ({ ...card, lane: changes.lanes[0] }))],
    hiddenLanes: board.hiddenLanes.filter((lane) => changes.lanes.includes(lane) && (!removed.size || lane !== changes.lanes[0])),
    collapsedLanes: board.collapsedLanes.filter((lane) => changes.lanes.includes(lane) && (!removed.size || lane !== changes.lanes[0])),
  };
}

export function removePersonalLane(
  board: PersonalBoardConfig,
  lane: string,
): PersonalBoardConfig {
  if (board.lanes.length <= 1) return board;
  const laneLabels = { ...board.laneLabels };
  delete laneLabels[lane];
  return configurePersonalLanes(board, {
    lanes: board.lanes.filter((value) => value !== lane),
    laneLabels,
    customLanes: board.customLanes.filter((item) => item.value !== lane),
    deletedLanes: [lane],
  });
}

/** Server limits for saved board definitions and lane-entry actions. */
export const MAX_CUSTOM_LANES = 30;
export const MAX_LANE_ACTIONS = 20;
type LaneLayout = Pick<BoardSettings, "lanes" | "customLanes" | "laneLabels">;
export interface LaneDefinition extends BoardLane {
  builtIn: boolean;
  /** Shown on the board; inactive definitions (built-in templates, unused custom lanes) can be added back. */
  active: boolean;
}

/** Active lanes in board order, then inactive definitions with their current names. */
export function laneDefinitions(board: LaneLayout): LaneDefinition[] {
  const builtIn = new Set(LANES.map((lane) => lane.value));
  const definitions = [...LANES, ...board.customLanes].map((lane) => lane.value);
  return [
    ...orderedLanes(board.lanes, board.customLanes, board.laneLabels).map((lane) => ({ ...lane, builtIn: builtIn.has(lane.value), active: true })),
    ...orderedLanes(definitions.filter((value) => !board.lanes.includes(value)), board.customLanes, board.laneLabels)
      .map((lane) => ({ ...lane, builtIn: builtIn.has(lane.value), active: false })),
  ];
}

/** Like project lane references: a stable value wins, otherwise an exact, unique current name. */
export function resolveBoardLane(board: LaneLayout, reference: string, options: { active?: boolean; exclude?: ReadonlySet<string> } = {}): LaneDefinition {
  const definitions = laneDefinitions(board).filter((lane) => !options.exclude?.has(lane.value));
  const direct = definitions.find((lane) => lane.value === reference);
  const matches = direct ? [direct] : definitions.filter((lane) => lane.label === reference);
  if (matches.length > 1) throw new ViewOperationError(`Lane name ${JSON.stringify(reference)} is ambiguous; use its stable lane value`);
  const lane = matches[0];
  if (!lane) throw new ViewOperationError(`Unknown lane ${JSON.stringify(reference)}; use a stable lane value or the exact current lane name`);
  if (options.active && !lane.active) throw new ViewOperationError(`Lane ${JSON.stringify(lane.label)} is not on the board; add it back first`);
  return lane;
}

export type LaneOperation =
  | { op: "create"; name: string; position?: number }
  | { op: "rename"; lane: string; name: string }
  | { op: "move"; lane: string; position: number }
  | { op: "delete"; lane: string }
  | { op: "add"; lane: string; position?: number }
  | { op: "hide" | "show" | "collapse" | "expand"; lane: string };
export interface LaneOperationResult {
  op: LaneOperation["op"];
  lane: BoardLane;
  /** Previous name of a renamed lane. */
  from?: string;
  /** 1-based position among the board's lanes after create, add or move. */
  position?: number;
}
const laneNameRule = "lane names start with a lowercase letter and use lowercase letters, digits and single dashes, at most 60 characters (for example in-review)";

/** Apply staged lane edits in order, exactly like Manage lanes followed by Save board:
 * deleting a lane drops its triggers and sync mappings and appends its saved cards to the
 * first remaining lane; a deleted built-in lane stays an empty, default-named template that
 * can only be added back by a later request. Issues are never changed. */
export function applyLaneOperations(board: PersonalBoardConfig, operations: readonly LaneOperation[],
  newLaneValue: () => string = () => `custom_${crypto.randomUUID()}`) {
  let lanes = [...board.lanes];
  let customLanes = [...board.customLanes];
  const laneLabels = { ...(board.laneLabels ?? {}) };
  const laneTriggers = { ...(board.laneTriggers ?? {}) };
  let projectSync = board.projectSync;
  let hiddenLanes = [...board.hiddenLanes], collapsedLanes = [...board.collapsedLanes];
  const persisted = new Set([...LANES, ...board.customLanes].map((lane) => lane.value));
  const deleted = new Set<string>();
  const results: LaneOperationResult[] = [];
  const layout = () => ({ lanes, customLanes, laneLabels });
  const find = (reference: string, active = false) => resolveBoardLane(layout(), reference, { active, exclude: deleted });
  // Deleted built-in templates keep their default names, so every definition counts.
  const nameTaken = (name: string, except?: string) => laneDefinitions(layout())
    .some((lane) => lane.value !== except && lane.label.toLowerCase() === name.toLowerCase());
  const checkName = (name: string, except?: string) => {
    if (!isLaneName(name)) throw new ViewOperationError(`Invalid lane name ${JSON.stringify(name)}: ${laneNameRule}`);
    if (nameTaken(name, except)) throw new ViewOperationError(`A lane named ${JSON.stringify(name)} already exists on this board`);
  };
  const place = (value: string, position?: number) => {
    lanes = moveLaneTo(lanes, value, position === undefined ? lanes.length : position - 1);
    return lanes.indexOf(value) + 1;
  };
  const toggle = (list: string[], value: string, on: boolean) => on ? [...new Set([...list, value])] : list.filter((item) => item !== value);
  for (const operation of operations) {
    if (operation.op === "create") {
      checkName(operation.name);
      if (customLanes.length >= MAX_CUSTOM_LANES) throw new ViewOperationError(`A board supports at most ${MAX_CUSTOM_LANES} custom lanes`);
      const lane = { value: newLaneValue(), label: operation.name };
      customLanes = [...customLanes, lane];
      results.push({ op: "create", lane, position: place(lane.value, operation.position) });
      continue;
    }
    const lane = find(operation.lane, ["move", "hide", "show", "collapse", "expand"].includes(operation.op));
    const reference = { value: lane.value, label: lane.label };
    switch (operation.op) {
      case "rename":
        checkName(operation.name, lane.value);
        if (operation.name !== lane.label) laneLabels[lane.value] = operation.name;
        results.push({ op: "rename", lane: { value: lane.value, label: operation.name }, from: lane.label });
        break;
      case "move":
        results.push({ op: "move", lane: reference, position: place(lane.value, operation.position) });
        break;
      case "add":
        if (lane.active) throw new ViewOperationError(`Lane ${JSON.stringify(lane.label)} is already on the board`);
        results.push({ op: "add", lane: reference, position: place(lane.value, operation.position) });
        break;
      case "delete": {
        if (lane.active && lanes.length === 1) throw new ViewOperationError("Keep at least one lane on the board");
        const template = LANES.find((item) => item.value === lane.value);
        if (template && laneDefinitions(layout()).some((item) => item.value !== lane.value && item.label.toLowerCase() === template.label))
          throw new ViewOperationError(`Rename the other ${template.label} lane before deleting this default lane`);
        lanes = lanes.filter((value) => value !== lane.value);
        customLanes = customLanes.filter((item) => item.value !== lane.value);
        delete laneLabels[lane.value];
        delete laneTriggers[lane.value];
        if (projectSync != null) projectSync = mapBoardProjectSyncs(projectSync, (sync) => ({
          ...sync, laneMapping: Object.fromEntries(Object.entries(sync.laneMapping).filter(([, destination]) => destination !== lane.value)),
        }));
        // A lane created earlier in this request was never saved and needs no relocation.
        if (persisted.has(lane.value)) deleted.add(lane.value);
        results.push({ op: "delete", lane: reference });
        break;
      }
      case "hide": case "show":
        hiddenLanes = toggle(hiddenLanes, lane.value, operation.op === "hide");
        results.push({ op: operation.op, lane: reference });
        break;
      case "collapse": case "expand":
        collapsedLanes = toggle(collapsedLanes, lane.value, operation.op === "collapse");
        results.push({ op: operation.op, lane: reference });
        break;
    }
  }
  const config = configurePersonalLanes({ ...board, hiddenLanes, collapsedLanes },
    { lanes, customLanes, laneLabels, laneTriggers, projectSync, deletedLanes: [...deleted] });
  return { config, results, deleted: [...deleted] };
}

const actionKeys: Record<BoardLaneAction["type"], readonly string[]> = {
  close: [], reopen: [], addTags: ["tags"], removeTags: ["tags"], comment: ["body"],
  moveRelated: ["relation", "transitive", "scope", "projectLane"], moveToProject: ["lane"],
};
/** Strictly validate one lane's ordered actions with explanatory messages; the server
 * rechecks permissions, mentions, attachments and project lanes. */
export function parseLaneActions(value: unknown): BoardLaneAction[] {
  if (!Array.isArray(value)) throw new ViewOperationError("Lane actions must be an array");
  if (value.length > MAX_LANE_ACTIONS) throw new ViewOperationError(`Use at most ${MAX_LANE_ACTIONS} actions per lane`);
  return value.map((action: unknown, index) => {
    const fail = (problem: string): never => { throw new ViewOperationError(`Action ${index + 1}: ${problem}`); };
    if (!action || typeof action !== "object" || Array.isArray(action)) return fail("expected an object with a type");
    const item = action as Record<string, unknown>;
    const type = item.type as BoardLaneAction["type"];
    if (typeof type !== "string" || !Object.hasOwn(actionKeys, type)) return fail(`unknown type ${JSON.stringify(item.type)}; use ${Object.keys(actionKeys).join(", ")}`);
    const unknown = Object.keys(item).find((key) => key !== "type" && !actionKeys[type].includes(key));
    if (unknown) fail(`unsupported field ${JSON.stringify(unknown)} for ${type}`);
    const text = (key: string, max: number) => typeof item[key] === "string" && (item[key] as string).trim() && (item[key] as string).length <= max ? item[key] as string : fail(`${key} must be non-empty text of at most ${max} characters`);
    switch (type) {
      case "close": case "reopen": return { type };
      case "addTags": case "removeTags": {
        const tags = item.tags;
        if (!Array.isArray(tags) || !tags.length || tags.length > 30 || tags.some((tag) => typeof tag !== "string" || tag.length > 50 || !isLabel(tag)))
          fail("tags must list 1-30 bare tags such as bug or needs-review (without #)");
        return { type, tags: [...new Set(tags as string[])] };
      }
      case "comment": return { type, body: text("body", 100000) };
      case "moveToProject": return { type, lane: text("lane", 100) };
      case "moveRelated": {
        const { relation, transitive, scope, projectLane } = item;
        if (!["children", "parents", "both"].includes(relation as string)) fail("relation must be children, parents or both");
        if (typeof transitive !== "boolean") fail("transitive must be true or false");
        if (!["current", "project", "both"].includes(scope as string)) fail("scope must be current, project or both");
        if (projectLane !== undefined && (scope === "current" || typeof projectLane !== "string" || !projectLane.trim() || projectLane.length > 100))
          fail("projectLane is a project lane value or name, and only applies to the project or both scopes");
        return { type, relation, transitive, scope, ...(projectLane === undefined ? {} : { projectLane }) } as BoardLaneAction;
      }
    }
  });
}

export interface LaneTriggerChange { lane: string; actions: readonly BoardLaneAction[] }
/** Replace the complete ordered action list of each listed lane; an empty list clears it.
 * A lane that mirrors project-board lanes through project sync already moves entering
 * issues on their project boards, so its actions cannot move them there as well. */
export function setLaneTriggers(board: LaneLayout & Pick<BoardSettings, "laneTriggers"> & Pick<SavedBoard, "projectSync">, changes: readonly LaneTriggerChange[]) {
  const laneTriggers = { ...(board.laneTriggers ?? {}) };
  const results: { lane: BoardLane; previous: BoardLaneAction[] }[] = [];
  const mirrored = mirroredLanes(board.projectSync);
  for (const change of changes) {
    const lane = resolveBoardLane(board, change.lane, { active: true });
    if (results.some((result) => result.lane.value === lane.value)) throw new ViewOperationError(`Lane ${JSON.stringify(lane.label)} is listed more than once`);
    let actions: BoardLaneAction[];
    try { actions = parseLaneActions(change.actions); }
    catch (error) { throw error instanceof ViewOperationError ? new ViewOperationError(`Lane ${JSON.stringify(lane.label)}: ${error.message}`) : error; }
    const conflict = mirrored.has(lane.value) ? actions.findIndex(movesOnProjectBoards) : -1;
    if (conflict >= 0) throw new ViewOperationError(`Lane ${JSON.stringify(lane.label)}: action ${conflict + 1} moves issues on project boards, but this lane mirrors project-board lanes through project sync and already moves entering issues there; remove moveToProject actions and use moveRelated with scope current`);
    results.push({ lane: { value: lane.value, label: lane.label }, previous: laneTriggers[lane.value] ?? [] });
    if (actions.length) laneTriggers[lane.value] = actions;
    else delete laneTriggers[lane.value];
  }
  return { laneTriggers, results };
}
