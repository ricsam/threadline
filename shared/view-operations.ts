import { LANES, type BoardCard, type BoardLane, type BoardLaneAction, type BoardProjectMove, type BoardProjectSyncConfig, type BoardSettings, type Issue, type Project, type SavedBoard, type User } from "./types";
import type { SavedTableView, ViewSummary } from "./views";
import type { DependencyCanvasResponse, DependencyCanvasState } from "./issue-dependencies";
import { issueFilterFields, matchesIssueFilters, matchesIssueSearch, type IssueFilter, type IssueFilterGroup } from "./issue-filters";
import { addCanvasRoots, removeCanvasIssues, CANVAS_ISSUE_LIMIT, CANVAS_ROOT_LIMIT } from "./canvas-membership";
import { canvasCardSides, changeCanvasSides, sameCanvasSides, type CanvasCardSides, type CanvasSideChanges } from "./canvas-sides";
import { sortLaneByRank } from "./issue-rank";
import { boardProjectSyncs, exactLaneMapping, mapBoardProjectSyncs, MAX_BOARD_SYNC_PROJECTS, mirroredLanes, withoutMirroredProjectMoves, type MirroredLaneTriggerChange } from "./board-project-sync";
import { issueBoardLanes } from "./issue-board-lanes";
import { orderedLanes } from "./board";
import {
  applyLaneOperations, canonicalJson, laneDefinitions, personalBoardCards, reorderPersonalCards, resolveBoardLane, setLaneTriggers,
  type LaneDefinition, type LaneOperation, type LaneOperationResult, type LaneTriggerChange, type PersonalBoardConfig,
} from "./saved-board-edits";
import { ViewOperationError } from "./view-errors";
export { ViewOperationError } from "./view-errors";

/** REST client operations behind the MCP view tools and the CLI view commands. Both
 * call the same REST routes with the caller's own credentials, so view and issue
 * permissions, validation, lane triggers and sync behave exactly as in the browser. */
export type ViewKind = ViewSummary["kind"];
export type ViewRequest = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
export interface ViewClient {
  /** A REST call in the selected workspace; failures carry `status` and the REST `apiError`. */
  request: ViewRequest;
  issueUrl(issue: Issue): string;
  viewUrl(id: string): string;
  projectUrl(project: Project): string;
}
/** Issues per add/move/remove call; a canvas itself holds at most 100 roots. */
export const VIEW_TARGET_LIMIT = 100;
export type IssueTargets = { issueIds?: readonly string[]; numbers?: readonly number[] };
export type IssueTarget = { issueId: string } | { number: number };
export interface FilterConditionInput {
  id?: string;
  field: IssueFilter["field"];
  operator?: IssueFilter["operator"];
  value?: string;
  values?: string[];
  valueTo?: string;
}
export interface FilterInput { conjunction?: IssueFilterGroup["conjunction"]; conditions?: FilterConditionInput[] }
export type SyncOperation =
  | { op: "add"; project: string; mapping?: Record<string, string> }
  | { op: "map"; project: string; mapping: Record<string, string | null> }
  | { op: "matchLabels"; project: string }
  | { op: "remove"; project: string }
  | { op: "disable" };
const MAX_ATTEMPTS = 3;

/** Exactly the requested issues, once each, in request order (IDs, then numbers). */
export function issueTargetList(input: IssueTargets): IssueTarget[] {
  const targets: IssueTarget[] = [
    ...[...new Set(input.issueIds ?? [])].map((issueId) => ({ issueId })),
    ...[...new Set(input.numbers ?? [])].map((number) => ({ number })),
  ];
  if (!targets.length) throw new ViewOperationError("Supply at least one issue in numbers and/or issueIds");
  if (targets.length > VIEW_TARGET_LIMIT) throw new ViewOperationError(`Supply at most ${VIEW_TARGET_LIMIT} issues per call`);
  return targets;
}
const targetLabel = (target: IssueTarget) => "number" in target ? `Issue !${target.number}` : `Issue ID ${target.issueId}`;

/** Friendly filter input in the stored format: missing IDs are generated, bare tags
 * and user IDs get their `label:`/`user:` prefixes and project slugs become IDs. */
export function normalizeFilterInput(input: FilterInput, projects: readonly Pick<Project, "id" | "slug">[] = []): IssueFilterGroup {
  const conditions = input.conditions ?? [];
  const used = new Set(conditions.flatMap((condition) => condition.id ? [condition.id] : []));
  let next = 1;
  const value = (field: IssueFilter["field"], raw: string) => {
    if (!raw.trim()) return raw;
    if (field === "labels" && raw !== "none" && !raw.startsWith("label:")) return `label:${raw.replace(/^#/, "")}`;
    if (field === "creator" && raw !== "unknown" && !raw.startsWith("user:")) return `user:${raw}`;
    if (field === "project" && raw !== "none" && !projects.some((project) => project.id === raw)) return projects.find((project) => project.slug === raw)?.id ?? raw;
    return raw;
  };
  return {
    conjunction: input.conjunction ?? "and",
    conditions: conditions.map((condition) => {
      if (!issueFilterFields.includes(condition.field)) throw new ViewOperationError(`Unknown filter field ${JSON.stringify(condition.field)}; use ${issueFilterFields.join(", ")}`);
      let id = condition.id;
      while (!id || (!condition.id && used.has(id))) id = `filter-${next++}`;
      used.add(id);
      return {
        id, field: condition.field, operator: condition.operator ?? "is", value: value(condition.field, condition.value ?? ""),
        ...(condition.values !== undefined ? { values: condition.values.map((item) => value(condition.field, item)) } : {}),
        ...(condition.valueTo !== undefined ? { valueTo: condition.valueTo } : {}),
      };
    }),
  };
}

/** Project-board placement of each issue, by stable lane value and current name. */
function projectPlacements(boards: Record<string, BoardSettings>) {
  const placements = new Map<string, { value: string; label: string; hidden: boolean }>();
  for (const board of Object.values(boards)) {
    const definitions = new Map([...LANES, ...board.customLanes].map((lane) => [lane.value, lane.label]));
    for (const card of board.cards) placements.set(card.issueId, {
      value: card.lane, label: board.laneLabels?.[card.lane] || definitions.get(card.lane) || card.lane, hidden: !board.lanes.includes(card.lane),
    });
  }
  return placements;
}
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
/** Only a stale revision is re-applied. Other conflicts, such as a lane action that
 * would touch a draft or an archived project, are real failures of the change. */
function staleRevision(error: unknown) {
  const detail = (error as { apiError?: unknown } | null)?.apiError ?? (error instanceof Error ? error.message : "");
  return statusOf(error) === 409 && /revision conflict|changed; reload/i.test(String(detail));
}
const configKeys = ["lanes", "customLanes", "laneLabels", "laneTriggers", "projectSync", "cards", "hiddenLanes", "collapsedLanes"] as const;
/** Only fields that differ are sent, so unrelated settings are never revalidated or replaced. */
function changedFields(board: SavedBoard, next: PersonalBoardConfig): Partial<PersonalBoardConfig> | null {
  const normal = (key: typeof configKeys[number], value: unknown) => key === "projectSync" ? value ?? null : key === "laneLabels" || key === "laneTriggers" ? value ?? {} : value;
  const patch: Partial<PersonalBoardConfig> = {};
  for (const key of configKeys) {
    if (canonicalJson(normal(key, next[key])) !== canonicalJson(normal(key, board[key]))) Object.assign(patch, { [key]: next[key] });
  }
  return Object.keys(patch).length ? patch : null;
}
const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);

export function viewOperations(client: ViewClient) {
  const { request } = client;
  const enc = encodeURIComponent;
  const identity = (view: ViewSummary) => ({ id: view.id, name: view.name, kind: view.kind, visibility: view.visibility,
    access: view.access, canManage: view.canManage, url: client.viewUrl(view.id) });
  const issueRef = (issue: Issue) => ({ id: issue.id, number: issue.number, title: issue.title, state: issue.state, url: client.issueUrl(issue) });
  async function view(id: string, kind?: ViewKind, write = false) {
    const { view } = await request<{ view: ViewSummary }>(`/api/views/${enc(id)}`);
    if (kind && view.kind !== kind) throw new ViewOperationError(`View is a ${view.kind}, not a ${kind}; list views of kind ${kind} to find one`);
    // An earlier, clearer failure only: every content write rechecks view write access.
    if (write && view.access !== "write") throw new ViewOperationError(`${capitalize(view.kind)} is read-only for you: view write permission required`, "access");
    return view;
  }
  // Names come from the authorized workspace directory, never a global user lookup.
  async function people() {
    const { users } = await request<{ users: User[] }>("/api/users");
    const names = new Map(users.map(({ id, name }) => [id, name]));
    return (id: string) => ({ id, name: names.get(id) ?? null });
  }
  async function issueIndex() {
    const data = await request<{ issues: Issue[]; boards: Record<string, BoardSettings> }>("/api/issues");
    return { ...data, byId: new Map(data.issues.map((issue) => [issue.id, issue])), byNumber: new Map(data.issues.map((issue) => [issue.number, issue])) };
  }
  type IssueIndex = Awaited<ReturnType<typeof issueIndex>>;
  const lookup = (index: IssueIndex, target: IssueTarget) => "number" in target ? index.byNumber.get(target.number) : index.byId.get(target.issueId);
  const cardRef = (index: IssueIndex, id: string) => {
    const issue = index.byId.get(id);
    return issue ? { ...issueRef(issue), projectId: issue.projectId } : { id };
  };
  const stale = (error: unknown, revision: number) => statusOf(error) === 409
    ? new ViewOperationError(`The view changed after revision ${revision} (${error instanceof Error ? error.message : "conflict"}); read its current revision and retry`, "failure")
    : error;
  async function filtersFor(input: FilterInput) {
    const projects = input.conditions?.some((condition) => condition.field === "project") ? (await request<{ projects: Project[] }>("/api/projects")).projects : [];
    return normalizeFilterInput(input, projects);
  }

  // View metadata --------------------------------------------------------------
  async function list(kind?: ViewKind) {
    const [{ views, canCreateShared }, person] = await Promise.all([request<{ views: ViewSummary[]; canCreateShared: boolean }>("/api/views"), people()]);
    return { views: views.filter((view) => kind === undefined || view.kind === kind)
      .map(({ ownerId, workspaceId, ...view }) => ({ ...view, owner: ownerId ? person(ownerId) : null, url: client.viewUrl(view.id) })), canCreateShared };
  }
  async function create(input: { name: string; kind: ViewKind; visibility?: ViewSummary["visibility"]; filters?: FilterInput; search?: string }) {
    if (input.kind === "canvas" && (input.filters !== undefined || input.search !== undefined)) throw new ViewOperationError("Canvases have no filters or search; only table and board views do");
    const filters = input.filters === undefined ? undefined : await filtersFor(input.filters);
    const { view } = await request<{ view: ViewSummary }>("/api/views", "POST", { name: input.name, kind: input.kind, visibility: input.visibility ?? "private",
      ...(filters ? { filters } : {}), ...(input.search !== undefined ? { search: input.search } : {}) });
    return { view: { ...identity(view), revision: view.revision } };
  }
  /** Without expectedRevision (CLI convenience) the current revision is read first. */
  async function update(id: string, input: { name?: string; visibility?: ViewSummary["visibility"]; expectedRevision?: number }) {
    if (input.name === undefined && input.visibility === undefined) throw new ViewOperationError("Supply a new name and/or visibility");
    const revision = input.expectedRevision ?? (await view(id)).revision;
    try {
      const { view: saved } = await request<{ view: ViewSummary }>(`/api/views/${enc(id)}`, "PATCH", { revision,
        ...(input.name !== undefined ? { name: input.name } : {}), ...(input.visibility !== undefined ? { visibility: input.visibility } : {}) });
      return { view: { ...identity(saved), revision: saved.revision } };
    } catch (error) { throw stale(error, revision); }
  }
  async function remove(id: string, expectedRevision?: number) {
    const current = await view(id);
    const revision = expectedRevision ?? current.revision;
    try { await request(`/api/views/${enc(id)}`, "DELETE", { revision }); }
    catch (error) { throw stale(error, revision); }
    return { deleted: { id: current.id, name: current.name, kind: current.kind, visibility: current.visibility, revision } };
  }
  /** Replace table/board filters and/or search. With expectedRevision a stale write fails;
   * without it (CLI convenience) the change is applied to the latest saved revision. */
  async function setFilters(id: string, input: { filters?: FilterInput; search?: string; expectedRevision?: number }) {
    if (input.filters === undefined && input.search === undefined) throw new ViewOperationError("Supply filters and/or search");
    const current = await view(id, undefined, true);
    if (current.kind === "canvas") throw new ViewOperationError("Canvases have no filters or search; only table and board views do");
    const filters = input.filters === undefined ? undefined : await filtersFor(input.filters);
    const body = { ...(filters ? { filters } : {}), ...(input.search !== undefined ? { search: input.search } : {}) };
    const path = `/api/views/${enc(id)}/${current.kind}`;
    const read = async () => current.kind === "table" ? (await request<{ table: SavedTableView }>(path)).table : (await request<{ board: SavedBoard }>(path)).board;
    for (let attempt = 1; ; attempt++) {
      const revision = input.expectedRevision ?? (await read()).revision;
      try {
        const saved = current.kind === "table" ? (await request<{ table: SavedTableView }>(path, "PATCH", { ...body, revision })).table
          : (await request<{ board: SavedBoard }>(path, "PATCH", { ...body, revision })).board;
        return { view: identity(current), revision: saved.revision, filters: saved.filters, search: saved.search };
      } catch (error) {
        if (input.expectedRevision !== undefined || !staleRevision(error) || attempt === MAX_ATTEMPTS) throw stale(error, revision);
      }
    }
  }

  // Canvases ----------------------------------------------------------------------
  const canvasPath = (view: ViewSummary) => `/api/views/${enc(view.id)}/canvas`;
  /** Apply one membership change to the latest saved canvas. Each PUT carries the
   * revision its state was read at; a 409 means a concurrent save won and nothing
   * was written, so re-read and re-apply the same change, a bounded number of times. */
  async function editCanvas(view: ViewSummary, change: (current: DependencyCanvasResponse) => DependencyCanvasState | null) {
    for (let attempt = 1; ; attempt++) {
      const before = await request<DependencyCanvasResponse>(canvasPath(view));
      const next = change(before);
      if (!next) return { before, after: before, changed: false };
      try {
        return { before, after: await request<DependencyCanvasResponse>(canvasPath(view), "PUT", next), changed: true };
      } catch (error) {
        if (!staleRevision(error)) throw error;
        if (attempt === MAX_ATTEMPTS) throw new ViewOperationError(`${error instanceof Error ? error.message : "Conflict"}. The canvas kept changing; read it again before retrying`, "failure");
      }
    }
  }
  /** Resolve additions up front through the issue routes, so unreadable issues and
   * drafts fail before any canvas write rather than being silently filtered. */
  async function canvasIssues(targets: IssueTarget[]) {
    const issues = new Map<string, Issue>();
    for (const target of targets) {
      let issue: Issue;
      try {
        issue = (await request<{ issue: Issue }>("number" in target ? `/api/issues/by-number/${target.number}` : `/api/issues/${enc(target.issueId)}`)).issue;
      } catch (error) {
        if (statusOf(error) === 404) throw new ViewOperationError(`${targetLabel(target)} not found or not readable`, "failure");
        throw error;
      }
      if (issue.state === "draft") throw new ViewOperationError(`${targetLabel(target)} is a personal draft; publish it before adding it to a canvas`);
      issues.set(issue.id, issue);
    }
    return [...issues.values()];
  }
  /** Match targets against the cards this caller can currently see on the canvas.
   * Hidden, unreachable and unreadable issues are never matched, so a caller can
   * neither remove nor probe another editor's inaccessible roots. */
  function displayedTargets(data: DependencyCanvasResponse, targets: IssueTarget[]) {
    const byId = new Map(data.issues.map((issue) => [issue.id, issue]));
    const byNumber = new Map(data.issues.map((issue) => [issue.number, issue]));
    const found = new Map<string, Issue>();
    const notOnCanvas: IssueTarget[] = [];
    for (const target of targets) {
      const issue = "issueId" in target ? byId.get(target.issueId) : byNumber.get(target.number);
      if (issue) found.set(issue.id, issue);
      else notOnCanvas.push(target);
    }
    return { issues: [...found.values()], notOnCanvas };
  }
  /** Cards that appeared or disappeared between two reads, in traversal order. */
  function cardChanges(before: DependencyCanvasResponse, after: DependencyCanvasResponse) {
    const previous = new Set(before.issues.map((issue) => issue.id));
    const current = new Set(after.issues.map((issue) => issue.id));
    return { shown: after.issues.filter((issue) => !previous.has(issue.id)), hidden: before.issues.filter((issue) => !current.has(issue.id)) };
  }
  async function canvasGet(id: string) {
    const current = await view(id, "canvas");
    const data = await request<DependencyCanvasResponse>(canvasPath(current));
    const roots = new Set(data.canvas.rootIds);
    // Compact projection: no bodies, comments or other full issue fields.
    return { view: identity(current), revision: data.canvas.revision, rootIds: data.canvas.rootIds, hiddenIds: data.canvas.hiddenIds,
      issues: data.issues.map((issue) => ({ ...issueRef(issue), projectId: issue.projectId, root: roots.has(issue.id), position: data.canvas.positions[issue.id] ?? null })),
      edges: data.edges };
  }
  async function canvasAdd(id: string, input: IssueTargets) {
    const targets = issueTargetList(input);
    const current = await view(id, "canvas", true);
    const issues = await canvasIssues(targets), ids = issues.map((issue) => issue.id);
    const { before, after, changed } = await editCanvas(current, (state) => {
      if (ids.every((issueId) => state.canvas.rootIds.includes(issueId))) return null;
      const next = addCanvasRoots(state.canvas, ids);
      if (next.rootIds.length > CANVAS_ROOT_LIMIT) throw new ViewOperationError(`A canvas holds at most ${CANVAS_ROOT_LIMIT} root issues; remove roots before adding more`);
      return next;
    });
    const previous = new Set(before.canvas.rootIds), roots = new Set(after.canvas.rootIds);
    // REST filters unreadable IDs; report rather than hide a permission change mid-call.
    const notAdded = issues.filter((issue) => !previous.has(issue.id) && !roots.has(issue.id));
    return { view: identity(current), revision: after.canvas.revision, changed,
      added: issues.filter((issue) => !previous.has(issue.id) && roots.has(issue.id)).map(issueRef),
      alreadyRoots: issues.filter((issue) => previous.has(issue.id)).map(issueRef),
      ...(notAdded.length ? { notAdded: notAdded.map(issueRef) } : {}),
      cardsAdded: cardChanges(before, after).shown.map(issueRef), rootCount: after.canvas.rootIds.length, issueCount: after.issues.length };
  }
  async function canvasRemove(id: string, input: IssueTargets) {
    const targets = issueTargetList(input);
    const current = await view(id, "canvas", true);
    let matched!: ReturnType<typeof displayedTargets>;
    const { before, after, changed } = await editCanvas(current, (state) => {
      matched = displayedTargets(state, targets);
      if (!matched.issues.length) return null;
      const next = removeCanvasIssues(state.canvas, matched.issues.map((issue) => issue.id));
      if (next.hiddenIds.length > CANVAS_ISSUE_LIMIT) throw new ViewOperationError(`A canvas remembers at most ${CANVAS_ISSUE_LIMIT} removed cards; restore some by adding them first`);
      return next;
    });
    const removed = new Set(matched.issues.map((issue) => issue.id));
    return { view: identity(current), revision: after.canvas.revision, changed,
      removed: matched.issues.map(issueRef), notOnCanvas: matched.notOnCanvas,
      alsoRemoved: cardChanges(before, after).hidden.filter((issue) => !removed.has(issue.id)).map(issueRef),
      rootCount: after.canvas.rootIds.length, issueCount: after.issues.length };
  }
  /** Card positions and arrow sides of displayed cards, like dragging cards and Arrow
   * sides in the browser. Positions are canvas coordinates; side changes apply to every
   * listed card ("none" clears a side, omitted sides are kept). Membership never changes. */
  async function canvasLayout(id: string, input: { positions?: readonly { target: IssueTarget; x: number; y: number }[]; sides?: { targets: readonly IssueTarget[]; changes: CanvasSideChanges } }) {
    const current = await view(id, "canvas", true);
    let placed: { issue: Issue; x: number; y: number }[] = [], sided: Issue[] = [], notOnCanvas: IssueTarget[] = [];
    const { after, changed } = await editCanvas(current, (state) => {
      const find = (target: IssueTarget) => displayedTargets(state, [target]).issues[0];
      placed = []; sided = []; notOnCanvas = [];
      const positions = { ...state.canvas.positions };
      for (const position of input.positions ?? []) {
        const issue = find(position.target);
        if (!issue) { notOnCanvas.push(position.target); continue; }
        positions[issue.id] = { x: position.x, y: position.y };
        placed.push({ issue, x: position.x, y: position.y });
      }
      for (const target of input.sides?.targets ?? []) {
        const issue = find(target);
        if (!issue) notOnCanvas.push(target);
        else if (!sided.includes(issue)) sided.push(issue);
      }
      const sides = input.sides && sided.length ? changeCanvasSides(state.canvas.sides, sided.map((issue) => issue.id), input.sides.changes) : state.canvas.sides;
      if (canonicalJson(positions) === canonicalJson(state.canvas.positions) && sameCanvasSides(sides, state.canvas.sides)) return null;
      return { ...state.canvas, positions, sides: sides ?? {} };
    });
    return { view: identity(current), revision: after.canvas.revision, changed,
      placed: placed.map(({ issue, x, y }) => ({ ...issueRef(issue), position: { x, y } })),
      sides: sided.map((issue) => ({ ...issueRef(issue), sides: canvasCardSides(after.canvas.sides, issue.id) as CanvasCardSides })),
      notOnCanvas };
  }

  // Tables ---------------------------------------------------------------------------
  /** A table is a saved query: its matching issues are computed exactly like the browser
   * table, over the issues this caller can read, sorted by number. */
  async function tableGet(id: string, options: { limit?: number; offset?: number } = {}) {
    const current = await view(id, "table");
    const limit = options.limit ?? 50, offset = options.offset ?? 0;
    const [{ table }, index, { users }] = await Promise.all([
      request<{ table: SavedTableView }>(`/api/views/${enc(id)}/table`), issueIndex(), request<{ users: User[] }>("/api/users"),
    ]);
    const lanes = issueBoardLanes(index.boards), placements = projectPlacements(index.boards);
    const matches = index.issues.filter((issue) => matchesIssueSearch(issue, table.search, users)
      && matchesIssueFilters(issue, table.filters, { users, lane: lanes.get(issue.id)?.value })).sort((a, b) => a.number - b.number);
    return { view: identity(current), revision: table.revision, filters: table.filters, search: table.search,
      total: matches.length, offset, limit, nextOffset: offset + limit < matches.length ? offset + limit : null,
      issues: matches.slice(offset, offset + limit).map((issue) => ({ ...issueRef(issue), projectId: issue.projectId, labels: issue.labels,
        boardLane: placements.get(issue.id) ?? null, rank: issue.rank, updatedAt: issue.updatedAt })) };
  }

  // Boards ---------------------------------------------------------------------------
  const boardPath = (id: string) => `/api/views/${enc(id)}/board`;
  const readBoard = async (id: string) => (await request<{ board: SavedBoard }>(boardPath(id))).board;
  /** Apply one change to the latest saved board (a read also pulls synced cards). A stale
   * revision means nothing was written, so the change is re-applied to a fresh read. */
  async function editBoard(current: ViewSummary, change: (board: SavedBoard) => Partial<PersonalBoardConfig> | null) {
    for (let attempt = 1; ; attempt++) {
      const before = await readBoard(current.id);
      const patch = change(before);
      if (!patch) return { before, after: before, changed: false, projectMoves: [] as BoardProjectMove[] };
      try {
        const saved = await request<{ board: SavedBoard; projectMoves?: BoardProjectMove[] }>(boardPath(current.id), "PATCH", { ...patch, revision: before.revision });
        return { before, after: saved.board, changed: true, projectMoves: saved.projectMoves ?? [] };
      } catch (error) {
        if (!staleRevision(error)) throw error;
        if (attempt === MAX_ATTEMPTS) throw new ViewOperationError(`${error instanceof Error ? error.message : "Conflict"}. The board kept changing; read it again before retrying`, "failure");
      }
    }
  }
  const laneRef = (board: BoardSettings, value: string): BoardLane => ({ value, label: laneDefinitions(board).find((lane) => lane.value === value)?.label ?? value });
  const placementsOf = (board: BoardSettings) => new Map(personalBoardCards(board).map((card) => [card.issueId, card.lane]));
  type SyncContext = Awaited<ReturnType<typeof syncContext>>;
  const projectRef = (context: Pick<SyncContext, "projects">, projectId: string) => {
    const project = context.projects.find((item) => item.id === projectId);
    return project ? { id: project.id, slug: project.slug, name: project.name } : { id: projectId, slug: null, name: null };
  };
  /** A project lane by stable value, named when its project board is readable. */
  const projectLaneRef = (boards: Record<string, BoardSettings>, projectId: string, value: string) => {
    const source = boards[projectId];
    return { value, label: source ? orderedLanes([value], source.customLanes, source.laneLabels)[0]?.label ?? null : null };
  };
  /** Project-board lanes each lane mirrors (empty when it mirrors none): adding or moving a
   * card there also moves the issue to its project's lane on its own project board. */
  function laneSummaries(board: SavedBoard, context: SyncContext) {
    const cards = personalBoardCards(board), mirrored = mirroredLanes(board.projectSync);
    return laneDefinitions(board).filter((lane) => lane.active).map((lane) => ({
      value: lane.value, label: lane.label, builtIn: lane.builtIn,
      hidden: board.hiddenLanes.includes(lane.value), collapsed: board.collapsedLanes.includes(lane.value),
      cardCount: cards.filter((card) => card.lane === lane.value).length, actions: board.laneTriggers?.[lane.value] ?? [],
      mirrors: [...(mirrored.get(lane.value) ?? [])].map(([projectId, value]) => ({ project: projectRef(context, projectId), lane: projectLaneRef(context.boards, projectId, value) })),
    }));
  }
  const availableLanes = (board: SavedBoard) => laneDefinitions(board).filter((lane) => !lane.active).map(({ value, label, builtIn }) => ({ value, label, builtIn }));
  /** Configured actions that ran because these cards entered a lane (added, or moved from another lane). */
  function triggered(board: SavedBoard, entries: BoardCard[], index: IssueIndex) {
    return board.lanes.flatMap((lane) => {
      const actions = board.laneTriggers?.[lane] ?? [], cohort = entries.filter((entry) => entry.lane === lane);
      return actions.length && cohort.length ? [{ lane: laneRef(board, lane), actions, issues: cohort.map((entry) => cardRef(index, entry.issueId)) }] : [];
    });
  }
  /** The server's best-effort project-board moves for cards that entered mirrored lanes:
   * moved issues, and those that kept their project placement with the reason. */
  async function projectMoveReceipts(moves: readonly BoardProjectMove[], index: IssueIndex) {
    const reported = moves.filter((move) => move.result !== "unchanged");
    if (!reported.length) return { projectMoves: [], projectMovesSkipped: [] };
    const context = { projects: (await request<{ projects: Project[] }>("/api/projects")).projects };
    const project = (projectId: string | null) => projectId === null ? null : projectRef(context, projectId);
    const lane = (projectId: string | null, value: string | null | undefined) => projectId === null || value == null ? null : projectLaneRef(index.boards, projectId, value);
    return {
      projectMoves: reported.filter((move) => move.result === "moved").map((move) => ({
        ...cardRef(index, move.issueId), project: project(move.projectId), from: lane(move.projectId, move.from), to: lane(move.projectId, move.projectLane)!,
      })),
      projectMovesSkipped: reported.filter((move) => move.result === "skipped").map((move) => ({
        ...cardRef(index, move.issueId), project: project(move.projectId), lane: lane(move.projectId, move.projectLane), reason: move.reason!,
      })),
    };
  }
  /** Cards shown after a write that were not shown before and were not requested. */
  function appeared(before: SavedBoard, after: SavedBoard, requested: Set<string>, index: IssueIndex) {
    const previous = placementsOf(before);
    return [...placementsOf(after)].filter(([id]) => !previous.has(id) && !requested.has(id))
      .map(([id, lane]) => ({ ...cardRef(index, id), lane: laneRef(after, lane) }));
  }
  async function syncContext(config: BoardProjectSyncConfig | undefined, index?: IssueIndex) {
    const syncs = boardProjectSyncs(config);
    const boards: Record<string, BoardSettings> = {};
    if (!syncs.length) return { projects: [] as Project[], boards };
    const { projects } = await request<{ projects: Project[] }>("/api/projects");
    await Promise.all(syncs.map(async (sync) => {
      const project = projects.find((item) => item.id === sync.projectId);
      // Source lane names are descriptive only; an unreadable source keeps its raw values.
      const source = project && (index?.boards[project.id] ?? await request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board`).then((data) => data.board, () => undefined));
      if (source) boards[sync.projectId] = source;
    }));
    return { projects, boards };
  }
  function describeSync(config: BoardProjectSyncConfig | undefined, board: BoardSettings, context: Awaited<ReturnType<typeof syncContext>>) {
    return boardProjectSyncs(config).map((sync) => {
      const project = context.projects.find((item) => item.id === sync.projectId);
      const source = context.boards[sync.projectId];
      return {
        projectId: sync.projectId,
        // null: the source project is unavailable to you; its configuration is kept.
        project: project ? { id: project.id, slug: project.slug, name: project.name, archived: !!project.archivedAt, url: client.projectUrl(project) } : null,
        mappings: Object.entries(sync.laneMapping).map(([from, to]) => ({
          from: { value: from, label: source ? orderedLanes([from], source.customLanes, source.laneLabels)[0]?.label ?? null : null },
          to: laneRef(board, to),
        })),
      };
    });
  }
  async function boardGet(id: string, options: { lane?: string; offset?: number; limit?: number } = {}) {
    const current = await view(id, "board");
    const [board, index] = await Promise.all([readBoard(id), issueIndex()]);
    const selected = options.lane === undefined ? undefined : resolveBoardLane(board, options.lane, { active: true });
    const offset = options.offset ?? 0, limit = options.limit ?? 100;
    const cards = personalBoardCards(board);
    const context = await syncContext(board.projectSync, index);
    // Cards in saved order, with each issue's rank (upvotes minus downvotes).
    const laneCard = (issueId: string) => {
      const issue = index.byId.get(issueId);
      return issue ? { ...cardRef(index, issueId), rank: issue.rank } : cardRef(index, issueId);
    };
    return {
      view: identity(current), revision: board.revision, filters: board.filters, search: board.search,
      lanes: laneSummaries(board, context).filter((lane) => !selected || lane.value === selected.value).map((lane) => {
        const members = cards.filter((card) => card.lane === lane.value);
        return { ...lane, cards: members.slice(offset, offset + limit).map((member) => laneCard(member.issueId)),
          nextOffset: offset + limit < members.length ? offset + limit : null };
      }),
      availableLanes: availableLanes(board),
      projectSync: describeSync(board.projectSync, board, context),
    };
  }
  /** Readable workspace issues, including closed issues and your own drafts. */
  function boardIssues(index: IssueIndex, targets: IssueTarget[]) {
    const issues: Issue[] = [];
    for (const target of targets) {
      const issue = lookup(index, target);
      if (!issue) throw new ViewOperationError(`${targetLabel(target)} not found or not readable`, "failure");
      if (!issues.includes(issue)) issues.push(issue);
    }
    return issues;
  }
  async function boardAdd(id: string, input: IssueTargets, lane?: string) {
    const targets = issueTargetList(input);
    const current = await view(id, "board", true);
    const issues = boardIssues(await issueIndex(), targets);
    let destination!: LaneDefinition;
    const { before, after, changed, projectMoves } = await editBoard(current, (board) => {
      destination = lane === undefined ? laneDefinitions(board)[0]! : resolveBoardLane(board, lane, { active: true });
      const placed = new Set(board.cards.map((card) => card.issueId));
      const additions = issues.filter((issue) => !placed.has(issue.id));
      // Like the browser's Add issues: appended to the destination lane, entering it.
      return additions.length ? { cards: [...personalBoardCards(board), ...additions.map((issue) => ({ issueId: issue.id, lane: destination.value }))] } : null;
    });
    const index = await issueIndex(), previous = placementsOf(before), placed = placementsOf(after);
    const added = issues.filter((issue) => !previous.has(issue.id) && placed.has(issue.id));
    const notAdded = issues.filter((issue) => !previous.has(issue.id) && !placed.has(issue.id));
    return { view: identity(current), revision: after.revision, changed, lane: { value: destination.value, label: destination.label },
      added: added.map((issue) => ({ ...cardRef(index, issue.id), lane: laneRef(after, placed.get(issue.id)!) })),
      alreadyOnBoard: issues.filter((issue) => previous.has(issue.id)).map((issue) => ({ ...cardRef(index, issue.id), lane: laneRef(before, previous.get(issue.id)!) })),
      ...(notAdded.length ? { notAdded: notAdded.map((issue) => cardRef(index, issue.id)) } : {}),
      alsoAdded: appeared(before, after, new Set(issues.map((issue) => issue.id)), index),
      triggered: changed ? triggered(before, added.map((issue) => ({ issueId: issue.id, lane: destination.value })), index) : [],
      ...await projectMoveReceipts(projectMoves, index) };
  }
  async function boardMove(id: string, input: IssueTargets, lane: string, placement: { before?: IssueTarget; position?: "top" | "bottom" } = {}) {
    const targets = issueTargetList(input);
    if (placement.before && placement.position) throw new ViewOperationError("Use either a before card or a top/bottom position, not both");
    const current = await view(id, "board", true);
    const index = await issueIndex();
    const anchor = placement.before && lookup(index, placement.before);
    let destination!: LaneDefinition, moving: Issue[] = [], notOnBoard: IssueTarget[] = [];
    const { before, after, changed, projectMoves } = await editBoard(current, (board) => {
      destination = resolveBoardLane(board, lane, { active: true });
      const cards = personalBoardCards(board), lanes = new Map(cards.map((card) => [card.issueId, card.lane]));
      moving = []; notOnBoard = [];
      for (const target of targets) {
        const issue = lookup(index, target);
        if (issue && lanes.has(issue.id)) { if (!moving.includes(issue)) moving.push(issue); }
        else notOnBoard.push(target);
      }
      if (!moving.length) return null;
      const ids = moving.map((issue) => issue.id);
      let beforeId: string | null = null;
      if (placement.before) {
        if (!anchor || lanes.get(anchor.id) !== destination.value) throw new ViewOperationError(`${targetLabel(placement.before)} is not a card in the ${destination.label} lane`);
        if (ids.includes(anchor.id)) throw new ViewOperationError("A card cannot be placed before itself");
        beforeId = anchor.id;
      } else if (placement.position === "top") beforeId = cards.find((card) => card.lane === destination.value && !ids.includes(card.issueId))?.issueId ?? null;
      const next = reorderPersonalCards(cards, ids, destination.value, beforeId);
      return canonicalJson(next) === canonicalJson(board.cards) ? null : { cards: next };
    });
    const fresh = await issueIndex(), previous = placementsOf(before), placed = placementsOf(after);
    const entries = moving.filter((issue) => previous.get(issue.id) !== destination.value).map((issue) => ({ issueId: issue.id, lane: destination.value }));
    // While a card is synced, its project lane wins over a local move to another lane: a
    // mirrored lane moves the issue there too, unless that best-effort move was skipped.
    // Order within a lane is the board's own, so reorders are never reverted.
    const reverted = moving.filter((issue) => placed.has(issue.id) && placed.get(issue.id) !== destination.value);
    return { view: identity(current), revision: after.revision, changed, lane: { value: destination.value, label: destination.label },
      moved: moving.map((issue) => ({ ...cardRef(fresh, issue.id), from: laneRef(before, previous.get(issue.id)!) })), notOnBoard,
      revertedBySync: reverted.map((issue) => ({ ...cardRef(fresh, issue.id), lane: laneRef(after, placed.get(issue.id)!) })),
      alsoAdded: appeared(before, after, new Set(moving.map((issue) => issue.id)), fresh),
      triggered: changed ? triggered(before, entries, fresh) : [],
      ...await projectMoveReceipts(projectMoves, fresh) };
  }
  async function boardRemove(id: string, input: IssueTargets) {
    const targets = issueTargetList(input);
    const current = await view(id, "board", true);
    const index = await issueIndex();
    let removing: Issue[] = [], notOnBoard: IssueTarget[] = [];
    const { before, after, changed } = await editBoard(current, (board) => {
      const placed = new Set(board.cards.map((card) => card.issueId));
      removing = []; notOnBoard = [];
      for (const target of targets) {
        const issue = lookup(index, target);
        if (issue && placed.has(issue.id)) { if (!removing.includes(issue)) removing.push(issue); }
        else notOnBoard.push(target);
      }
      const ids = new Set(removing.map((issue) => issue.id));
      return ids.size ? { cards: board.cards.filter((card) => !ids.has(card.issueId)) } : null;
    });
    const previous = placementsOf(before), placed = placementsOf(after);
    return { view: identity(current), revision: after.revision, changed,
      removed: removing.filter((issue) => !placed.has(issue.id)).map((issue) => ({ ...cardRef(index, issue.id), lane: laneRef(before, previous.get(issue.id)!) })),
      notOnBoard,
      // A synced card returns with the next pull: remove it on its project board, or stop syncing its lane.
      stillOnBoard: removing.filter((issue) => placed.has(issue.id)).map((issue) => ({ ...cardRef(index, issue.id), lane: laneRef(after, placed.get(issue.id)!) })) };
  }
  /** Sort a lane by rank, highest first, like Sort by rank in the browser: every card you
   * can read is sorted (filters do not matter), equal ranks and unreadable cards keep
   * their places. Ordering needs no issue rights and runs no lane actions. */
  async function boardSortLane(id: string, lane: string) {
    const current = await view(id, "board", true);
    const index = await issueIndex();
    const ranks = new Map(index.issues.map((issue) => [issue.id, issue.rank]));
    let destination!: LaneDefinition;
    const { after, changed } = await editBoard(current, (board) => {
      destination = resolveBoardLane(board, lane, { active: true });
      const cards = personalBoardCards(board);
      const sorted = sortLaneByRank(cards, destination.value, (issueId) => ranks.get(issueId));
      return sorted.every((card, position) => card.issueId === cards[position]!.issueId) ? null : { cards: sorted };
    });
    return { view: identity(current), revision: after.revision, changed, lane: { value: destination.value, label: destination.label },
      cards: personalBoardCards(after).filter((card) => card.lane === destination.value).map((card) => {
        const issue = index.byId.get(card.issueId);
        return issue ? { ...cardRef(index, card.issueId), rank: issue.rank } : cardRef(index, card.issueId);
      }) };
  }
  async function boardUpdateLanes(id: string, operations: readonly LaneOperation[]) {
    if (!operations.length) throw new ViewOperationError("Supply at least one lane operation");
    const current = await view(id, "board", true);
    let results: LaneOperationResult[] = [], deleted: string[] = [];
    const { before, after, changed } = await editBoard(current, (board) => {
      const applied = applyLaneOperations(board, operations);
      results = applied.results; deleted = applied.deleted;
      return changedFields(board, applied.config);
    });
    const index = await issueIndex(), placed = placementsOf(after), removedLanes = new Set(deleted);
    const relocated = before.cards.filter((card) => removedLanes.has(card.lane) && placed.has(card.issueId))
      .map((card) => ({ ...cardRef(index, card.issueId), lane: laneRef(after, placed.get(card.issueId)!) }));
    return { view: identity(current), revision: after.revision, changed, operations: results,
      lanes: laneSummaries(after, await syncContext(after.projectSync, index)), availableLanes: availableLanes(after), relocated };
  }
  async function boardSetTriggers(id: string, changes: readonly LaneTriggerChange[]) {
    if (!changes.length) throw new ViewOperationError("Supply at least one lane and its actions");
    const current = await view(id, "board", true);
    let results: ReturnType<typeof setLaneTriggers>["results"] = [];
    const { after, changed } = await editBoard(current, (board) => {
      const applied = setLaneTriggers(board, changes);
      results = applied.results;
      return canonicalJson(applied.laneTriggers) === canonicalJson(board.laneTriggers ?? {}) ? null : { laneTriggers: applied.laneTriggers };
    });
    return { view: identity(current), revision: after.revision, changed,
      lanes: results.map(({ lane, previous }) => ({ ...lane, previous, actions: after.laneTriggers?.[lane.value] ?? [] })) };
  }
  async function boardUpdateSync(id: string, operations: readonly SyncOperation[]) {
    if (!operations.length) throw new ViewOperationError("Supply at least one sync operation");
    const current = await view(id, "board", true);
    const { projects } = await request<{ projects: Project[] }>("/api/projects");
    const readable = (reference: string) => {
      const project = projects.find((item) => item.id === reference) ?? projects.find((item) => item.slug === reference);
      if (!project) throw new ViewOperationError(`Project ${JSON.stringify(reference)} not found or not readable`, "failure");
      return project;
    };
    // Source lanes are read once; the server rejects a mapping to a lane deleted meanwhile.
    const sources = new Map<string, BoardLane[]>();
    for (const operation of operations) {
      if (operation.op !== "add" && operation.op !== "map" && operation.op !== "matchLabels") continue;
      const project = readable(operation.project);
      if (sources.has(project.id)) continue;
      const { board } = await request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board`);
      sources.set(project.id, orderedLanes(board.lanes, board.customLanes, board.laneLabels));
    }
    const sourceLane = (project: Project, reference: string) => {
      const lanes = sources.get(project.id)!;
      const direct = lanes.find((lane) => lane.value === reference);
      const matches = direct ? [direct] : lanes.filter((lane) => lane.label === reference);
      if (matches.length !== 1) throw new ViewOperationError(`${matches.length ? "Ambiguous" : "Unknown"} lane ${JSON.stringify(reference)} on project ${project.slug}; map its visible lanes by stable value or exact name`);
      return matches[0]!.value;
    };
    type Result = { op: SyncOperation["op"]; project?: { id: string; slug: string | null; name: string | null } };
    let results: Result[] = [], superseded: MirroredLaneTriggerChange[] = [];
    const { before, after, changed } = await editBoard(current, (board) => {
      let sync: BoardProjectSyncConfig = board.projectSync ?? null;
      results = [];
      const destinations = laneDefinitions(board).filter((lane) => lane.active);
      const destination = (reference: string) => resolveBoardLane(board, reference, { active: true }).value;
      const describe = (projectId: string) => {
        const project = projects.find((item) => item.id === projectId);
        return { id: projectId, slug: project?.slug ?? null, name: project?.name ?? null };
      };
      for (const operation of operations) {
        if (operation.op === "disable") { sync = null; results.push({ op: "disable" }); continue; }
        if (operation.op === "remove") {
          // An unavailable source can still be removed by its project ID.
          const configured = boardProjectSyncs(sync).find((item) => item.projectId === operation.project)
            ?? boardProjectSyncs(sync).find((item) => item.projectId === projects.find((project) => project.slug === operation.project)?.id);
          if (!configured) throw new ViewOperationError(`Project ${JSON.stringify(operation.project)} is not a sync source of this board`);
          const next = boardProjectSyncs(sync).filter((item) => item.projectId !== configured.projectId);
          sync = next.length ? next : null;
          results.push({ op: "remove", project: describe(configured.projectId) });
          continue;
        }
        const project = readable(operation.project);
        const existing = boardProjectSyncs(sync).find((item) => item.projectId === project.id);
        let laneMapping: Record<string, string>;
        if (operation.op === "add") {
          if (existing) throw new ViewOperationError(`Project ${project.slug} is already a sync source; use map or matchLabels to change its lanes`);
          if (boardProjectSyncs(sync).length >= MAX_BOARD_SYNC_PROJECTS) throw new ViewOperationError(`A board can sync at most ${MAX_BOARD_SYNC_PROJECTS} projects`);
          laneMapping = operation.mapping
            ? Object.fromEntries(Object.entries(operation.mapping).map(([from, to]) => [sourceLane(project, from), destination(to)]))
            : exactLaneMapping(sources.get(project.id)!, destinations);
          sync = [...boardProjectSyncs(sync), { projectId: project.id, laneMapping }];
        } else {
          if (!existing) throw new ViewOperationError(`Project ${project.slug} is not a sync source of this board; add it first`);
          if (operation.op === "matchLabels") laneMapping = exactLaneMapping(sources.get(project.id)!, destinations);
          else {
            laneMapping = { ...existing.laneMapping };
            for (const [from, to] of Object.entries(operation.mapping)) {
              // A stale mapping of a since-deleted source lane can still be removed by its value.
              if (to === null && Object.hasOwn(laneMapping, from)) delete laneMapping[from];
              else if (to === null) delete laneMapping[sourceLane(project, from)];
              else laneMapping[sourceLane(project, from)] = destination(to);
            }
          }
          sync = mapBoardProjectSyncs(sync, (item) => item.projectId === project.id ? { ...item, laneMapping } : item);
        }
        results.push({ op: operation.op, project: describe(project.id) });
      }
      // Like the browser: lanes that now mirror project-board lanes move entering issues
      // there themselves, so project-board moves among their actions are superseded.
      const { laneTriggers, changes } = withoutMirroredProjectMoves(board.laneTriggers, sync);
      superseded = [...changes].sort((a, b) => board.lanes.indexOf(a.lane) - board.lanes.indexOf(b.lane));
      const patch: Partial<PersonalBoardConfig> = {};
      if (canonicalJson(sync) !== canonicalJson(board.projectSync ?? null)) patch.projectSync = sync;
      if (changes.length) patch.laneTriggers = laneTriggers;
      return Object.keys(patch).length ? patch : null;
    });
    const index = await issueIndex(), previous = placementsOf(before), placed = placementsOf(after);
    const context = await syncContext(after.projectSync, index);
    return { view: identity(current), revision: after.revision, changed, operations: results,
      projectSync: describeSync(after.projectSync, after, context),
      mirroredLanes: laneSummaries(after, context).filter((lane) => lane.mirrors.length).map(({ value, label, mirrors }) => ({ value, label, mirrors })),
      triggersChanged: superseded.map(({ lane, before: action, after: replacement }) => ({ lane: laneRef(after, lane), before: action, after: replacement })),
      cardsAdded: [...placed].filter(([issueId]) => !previous.has(issueId)).map(([issueId, lane]) => ({ ...cardRef(index, issueId), lane: laneRef(after, lane) })),
      cardsRemoved: [...previous].filter(([issueId]) => !placed.has(issueId)).map(([issueId, lane]) => ({ ...cardRef(index, issueId), lane: laneRef(before, lane) })) };
  }

  return { list, create, update, remove, setFilters, canvasGet, canvasAdd, canvasRemove, canvasLayout, tableGet,
    boardGet, boardAdd, boardMove, boardRemove, boardSortLane, boardUpdateLanes, boardSetTriggers, boardUpdateSync };
}
export type ViewOperations = ReturnType<typeof viewOperations>;
