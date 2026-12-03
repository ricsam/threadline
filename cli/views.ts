import type { BoardLaneAction } from "../shared/types";
import type { IssueFilterGroup } from "../shared/issue-filters";
import type { CanvasSideChanges } from "../shared/canvas-sides";
import { viewOperations, ViewOperationError, type FilterConditionInput, type FilterInput, type IssueTarget, type SyncOperation } from "../shared/view-operations";
import type { LaneOperation, LaneTriggerChange } from "../shared/saved-board-edits";
import { type Api, CliError, clean, issueTarget, table, viewTarget, workspaceSlug } from "./core";
import type { IssueObject, Model } from "./model";
import { issueGroups, issueTable, type Format } from "./render";

/** View, canvas, table and board commands. They share their REST operations with the
 * MCP tools (shared/view-operations.ts), so both mean exactly what the browser means. */
type Flags = Record<string, string[]>;
export type Spec = { values?: string[]; booleans?: string[]; repeat?: string[]; args: number | [number, number]; usage?: string };
const laneFlags = ["create", "rename", "move", "delete", "add", "hide", "show", "collapse", "expand"];
const syncFlags = ["add", "map", "unmap", "match-labels", "remove"];
const MAX_ISSUES = 100;
export const viewSpecs: Record<string, Spec> = {
  "view list": { values: ["kind"], args: 0 },
  "view create": { values: ["name", "kind", "visibility", "filters-file", "search"], args: 0 },
  "view edit": { values: ["name", "visibility", "revision"], args: 1 },
  "view delete": { values: ["revision"], args: 1 },
  "view filter": { values: ["filters-file", "search", "revision"], args: 1 },
  "canvas view": { args: 1 },
  "canvas add": { args: [2, MAX_ISSUES + 1] },
  "canvas remove": { args: [2, MAX_ISSUES + 1] },
  "canvas place": { args: [2, MAX_ISSUES + 1], usage: "canvas place expects a view and 1-100 ISSUE=X,Y positions." },
  "canvas sides": { values: ["top", "right", "bottom", "left"], booleans: ["reset"], args: [2, MAX_ISSUES + 1] },
  "table view": { values: ["limit", "offset"], args: 1 },
  "board view": { values: ["lane", "limit", "offset"], args: 1 },
  "board add": { values: ["lane"], args: [2, MAX_ISSUES + 1] },
  "board move": { values: ["lane", "before"], booleans: ["top"], args: [2, MAX_ISSUES + 1] },
  "board remove": { args: [2, MAX_ISSUES + 1] },
  "board sort": { args: 2, usage: "board sort expects a view and a lane: board sort VIEW LANE." },
  "board lanes": { values: laneFlags, repeat: laneFlags, args: 1 },
  "board triggers": { values: ["file", "clear"], repeat: ["clear"], args: 1 },
  "board sync": { values: syncFlags, booleans: ["disable"], repeat: syncFlags, args: 1 },
};
export const VIEW_HELP = `  view list [--kind board|canvas|table]
  view create --name NAME --kind board|canvas|table [--visibility private|workspace]
              [--filters-file PATH|-] [--search TEXT]
  view edit VIEW [--name NAME] [--visibility private|workspace] [--revision N]
  view delete VIEW [--revision N]
  view filter VIEW [--filters-file PATH|-] [--search TEXT] [--revision N]
  canvas view VIEW
  canvas add|remove VIEW ISSUE...
  canvas place VIEW ISSUE=X,Y...
  canvas sides VIEW ISSUE... [--top|--right|--bottom|--left dependencies|dependents|none] [--reset]
  table view VIEW [--limit N] [--offset N]
  board view VIEW [--lane LANE] [--limit N] [--offset N]
  board add VIEW ISSUE... [--lane LANE]
  board move VIEW ISSUE... --lane LANE [--before ISSUE | --top]
  board remove VIEW ISSUE...
  board sort VIEW LANE
  board lanes VIEW [--create NAME] [--rename LANE=NAME] [--move LANE=POSITION]
                   [--delete LANE] [--add LANE] [--hide|--show|--collapse|--expand LANE]
  board triggers VIEW [--file PATH|-] [--clear LANE]
  board sync VIEW [--add PROJECT[:SRC=DEST,...]] [--map PROJECT:SRC=DEST,...]
                  [--unmap PROJECT:SRC,...] [--match-labels PROJECT] [--remove PROJECT]
                  [--disable]`;
export const VIEW_HELP_NOTES = `VIEW is a view ID from view list or a same-origin view URL. LANE is a stable lane
value or exact lane name. Board views pull project boards through board sync. A lane
that sync maps 1:1 to project lanes mirrors them: adding or moving a card there also
moves the issue on its project board (best effort). Other lanes push changes up only
through lane triggers (moveToProject), which mirrored lanes cannot have; project
boards never push to views. Lane and sync options repeat and apply in order as one
save. Board triggers --file takes JSON {"LANE": [actions]}; [] clears a lane. board sort
orders a lane by rank, highest first. canvas place sets card positions (canvas
coordinates); canvas sides sets where arrows leave (dependencies) and arrive
(dependents) on each card: none clears a side and --reset restores the default.`;

const integer = (value: string, name: string, min: number, max: number) => {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new CliError(`--${name} must be an integer from ${min} to ${max}.`, 2);
  return Number(value);
};
/** Command-specific usage checks; requests and server state are checked later. */
export function validateViewFlags(command: string, flags: Flags) {
  const usage = (message: string): never => { throw new CliError(message, 2); };
  if (flags.kind && !["board", "canvas", "table"].includes(flags.kind[0]!)) usage("--kind must be board, canvas or table.");
  if (flags.visibility && !["private", "workspace"].includes(flags.visibility[0]!)) usage("--visibility must be private or workspace.");
  if (flags.revision) integer(flags.revision[0]!, "revision", 0, Number.MAX_SAFE_INTEGER - 1);
  if (flags.offset) integer(flags.offset[0]!, "offset", 0, 1_000_000);
  if (flags.limit) integer(flags.limit[0]!, "limit", 1, command === "table view" ? 200 : 1000);
  if (flags.search && flags.search[0]!.length > 1000) usage("--search must be at most 1000 characters.");
  for (const key of ["lane", "before", "file", "filters-file", ...laneFlags, ...syncFlags, "clear"]) if (flags[key]?.some((value) => !value.trim())) usage(`--${key} cannot be empty.`);
  if (command === "view create") {
    if (!flags.name || !flags.kind) usage("view create requires --name and --kind.");
    if (flags.kind![0] === "canvas" && (flags["filters-file"] || flags.search)) usage("Canvases have no filters or search.");
  }
  if (command === "view edit" && !flags.name && !flags.visibility) usage("view edit requires --name and/or --visibility.");
  if (command === "view filter" && !flags["filters-file"] && !flags.search) usage("view filter requires --filters-file and/or --search.");
  if (command === "board move") {
    if (!flags.lane) usage("board move requires --lane.");
    if (flags.before && flags.top) usage("Use only one of --before and --top.");
  }
  if (command === "board lanes" && !laneFlags.some((key) => flags[key])) usage("board lanes requires at least one lane option.");
  if (command === "board triggers" && !flags.file && !flags.clear) usage("board triggers requires --file and/or --clear.");
  if (command === "board sync" && !syncFlags.some((key) => flags[key]) && !flags.disable) usage("board sync requires at least one sync option.");
  if (command === "canvas sides") {
    for (const side of sides) if (flags[side] && !Object.hasOwn(sideRoles, flags[side][0]!)) usage(`--${side} must be dependencies, dependents or none.`);
    if (flags.reset && sides.some((side) => flags[side])) usage("Use either --reset or side options.");
    if (!flags.reset && !sides.some((side) => flags[side])) usage("canvas sides requires --top, --right, --bottom, --left or --reset.");
  }
  if (flags["filters-file"]?.[0] === "-" && flags.file?.[0] === "-") usage("Only one option can read stdin.");
}
const sides = ["top", "right", "bottom", "left"] as const;
/** Side roles by API name, or by the browser's labels (Depends on, Blocks). */
const sideRoles: Record<string, "dependencies" | "dependents" | "none"> = { dependencies: "dependencies", "depends-on": "dependencies", dependents: "dependents", blocks: "dependents", none: "none" };
/** ISSUE=X,Y with canvas coordinates. */
function placement(raw: string) {
  const index = raw.lastIndexOf("=");
  const match = index > 0 ? /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(raw.slice(index + 1)) : null;
  if (!match || Math.abs(Number(match[1])) > 1e7 || Math.abs(Number(match[2])) > 1e7) throw new CliError(`Use ISSUE=X,Y with coordinates from -10000000 to 10000000, not ${JSON.stringify(raw)}.`, 2);
  return { issue: raw.slice(0, index), x: Number(match[1]), y: Number(match[2]) };
}

/** URLs name their workspace; every URL must agree with each other and any selection. */
export function viewWorkspace(command: string, args: string[], flags: Flags, host: string, selected?: string) {
  let workspace = selected === undefined ? undefined : workspaceSlug(selected);
  const agree = (inferred: string | undefined) => {
    if (inferred === undefined) return;
    if (workspace !== undefined && workspace !== inferred) throw new CliError("URL workspace conflicts with --workspace, THREADLINE_WORKSPACE or another URL.", 2);
    workspace = inferred;
  };
  if (args[0] !== undefined) agree(viewTarget(args[0], host).workspace);
  const issues = command === "canvas place" ? args.slice(1).map((raw) => placement(raw).issue) : command === "board sort" ? [] : args.slice(1);
  for (const raw of [...issues, ...(flags.before ?? [])]) if (/^https?:/i.test(raw)) agree(issueTarget(raw, host).workspace);
  return workspace ?? "default";
}

const pair = (value: string, form: string) => {
  const index = value.indexOf("=");
  if (index <= 0 || index === value.length - 1) throw new CliError(`Use ${form}.`, 2);
  return [value.slice(0, index), value.slice(index + 1)] as const;
};
function laneOperations(ordered: [string, string][]): LaneOperation[] {
  return ordered.filter(([key]) => laneFlags.includes(key)).map(([key, value]): LaneOperation => {
    if (key === "create") return { op: "create", name: value };
    if (key === "rename") { const [lane, name] = pair(value, "--rename LANE=NAME"); return { op: "rename", lane, name }; }
    if (key === "move") { const [lane, position] = pair(value, "--move LANE=POSITION"); return { op: "move", lane, position: integer(position, "move position", 1, 100) }; }
    return { op: key as "delete" | "add" | "hide" | "show" | "collapse" | "expand", lane: value };
  });
}
/** PROJECT:SRC=DEST,... (mapping optional for --add). */
function projectMapping(value: string, flag: string, required: boolean) {
  const index = value.indexOf(":");
  const project = index < 0 ? value : value.slice(0, index);
  if (!project || required && index < 0) throw new CliError(`Use --${flag} PROJECT:SOURCE_LANE=BOARD_LANE[,...].`, 2);
  if (index < 0) return { project };
  const mapping = Object.fromEntries(value.slice(index + 1).split(",").map((entry) => pair(entry, `--${flag} PROJECT:SOURCE_LANE=BOARD_LANE[,...]`)));
  return { project, mapping };
}
function syncOperations(ordered: [string, string][]): SyncOperation[] {
  return ordered.flatMap(([key, value]): SyncOperation[] => {
    if (key === "disable") return [{ op: "disable" }];
    if (key === "add") return [{ op: "add", ...projectMapping(value, "add", false) }];
    if (key === "map") { const { project, mapping } = projectMapping(value, "map", true); return [{ op: "map", project, mapping: mapping! }]; }
    if (key === "unmap") {
      const index = value.indexOf(":");
      if (index <= 0 || index === value.length - 1) throw new CliError("Use --unmap PROJECT:SOURCE_LANE[,...].", 2);
      return [{ op: "map", project: value.slice(0, index), mapping: Object.fromEntries(value.slice(index + 1).split(",").map((lane) => [lane, null])) }];
    }
    if (key === "match-labels") return [{ op: "matchLabels", project: value }];
    if (key === "remove") return [{ op: "remove", project: value }];
    return [];
  });
}
export function json(text: string, flag: string): unknown {
  try { return JSON.parse(text); } catch { throw new CliError(`--${flag} must contain valid JSON.`, 2); }
}
const conditionKeys = new Set(["id", "field", "operator", "value", "values", "valueTo"]);
/** A filter group {conjunction?, conditions} or just the conditions array. */
export function filterInput(data: unknown): FilterInput {
  const group = Array.isArray(data) ? { conditions: data } : data;
  const fail = (): never => { throw new CliError("--filters-file must be JSON {\"conjunction\": \"and\"|\"or\", \"conditions\": [{\"field\", \"operator\", \"value\"|\"values\", \"valueTo\"}]}.", 2); };
  if (!group || typeof group !== "object") return fail();
  const { conjunction, conditions, ...rest } = group as Record<string, unknown>;
  if (Object.keys(rest).length || conjunction !== undefined && conjunction !== "and" && conjunction !== "or" || !Array.isArray(conditions) || conditions.length > 50) return fail();
  for (const condition of conditions) {
    if (!condition || typeof condition !== "object" || Array.isArray(condition)) fail();
    for (const [key, value] of Object.entries(condition)) {
      if (!conditionKeys.has(key) || (key === "values" ? !Array.isArray(value) || value.some((item) => typeof item !== "string") : typeof value !== "string")) fail();
    }
    if (typeof (condition as { field?: unknown }).field !== "string") fail();
  }
  return { ...(conjunction ? { conjunction: conjunction as "and" | "or" } : {}), conditions: conditions as FilterConditionInput[] };
}
export function triggerChanges(data: unknown): LaneTriggerChange[] {
  if (Array.isArray(data)) return data.map((entry) => {
    if (!entry || typeof entry !== "object" || typeof entry.lane !== "string") throw new CliError("--file entries must be {\"lane\": LANE, \"actions\": [...]}.", 2);
    return { lane: entry.lane, actions: entry.actions };
  });
  if (!data || typeof data !== "object") throw new CliError("--file must be JSON {\"LANE\": [actions], ...}.", 2);
  return Object.entries(data).map(([lane, actions]) => ({ lane, actions }));
}

type Card = { id: string; number?: number; title?: string; state?: string };
type LaneRef = { value: string; label: string };
type ProjectLane = { value: string; label: string | null };
type Mirror = { project: { id: string; slug: string | null }; lane: ProjectLane };
const issueLabel = (card: Card) => card.number === undefined ? `issue ${card.id}` : `!${card.number}`;
const cards = (items: Card[]) => items.map(issueLabel).join(", ");
const withLanes = (items: (Card & { lane: LaneRef })[]) => items.map((item) => `${issueLabel(item)} (${item.lane.label})`).join(", ");
const targets = (items: ({ number: number } | { issueId: string })[]) => items.map((item) => "number" in item ? `!${item.number}` : `issue ${item.issueId}`).join(", ");
const projectLane = (project: { id: string; slug: string | null } | null, lane: ProjectLane | null) =>
  `${project?.slug ?? project?.id ?? "no project"}${lane ? `: ${lane.label ?? lane.value}` : ""}`;
const mirrors = (items: Mirror[]) => items.map((item) => projectLane(item.project, item.lane)).join(", ");
const skipReasons: Record<string, string> = {
  notMapped: "its project maps no lane here", draft: "draft", permission: "no issue edit access",
  archived: "project archived", laneUnavailable: "project lane unavailable",
};
/** The best-effort project-board moves of cards that entered mirrored lanes. */
const projectMoves = (data: {
  projectMoves: (Card & { project: Mirror["project"] | null; from: ProjectLane | null; to: ProjectLane })[];
  projectMovesSkipped: (Card & { project: Mirror["project"] | null; lane: ProjectLane | null; reason: string })[];
}) => [
  data.projectMoves.length ? `Also moved on project boards: ${data.projectMoves.map((item) => `${issueLabel(item)} (${projectLane(item.project, item.to)})`).join(", ")}` : undefined,
  data.projectMovesSkipped.length ? `Not moved on project boards: ${data.projectMovesSkipped.map((item) => `${issueLabel(item)} (${skipReasons[item.reason] ?? item.reason})`).join(", ")}` : undefined,
];
export function action(item: BoardLaneAction): string {
  switch (item.type) {
    case "addTags": case "removeTags": return `${item.type} ${item.tags.map((tag) => `#${tag}`).join(" ")}`;
    case "moveToProject": return `moveToProject ${item.lane}`;
    case "moveRelated": return `moveRelated ${item.relation}${item.transitive ? " transitive" : ""} on ${item.scope}${item.projectLane ? ` lane ${item.projectLane}` : ""}`;
    default: return item.type;
  }
}
export const actions = (items: BoardLaneAction[]) => items.length ? items.map(action).join("; ") : "none";
export const filterText = (filters: IssueFilterGroup, search?: string) => {
  const conditions = filters.conditions.map((item) => `${item.field} ${item.operator} ${item.values ? item.values.join("|") : item.value}${item.valueTo ? `..${item.valueTo}` : ""}`);
  return `Filters: ${conditions.join(` ${filters.conjunction.toUpperCase()} `) || "none"}${search === undefined ? "" : `\nSearch: ${search || "none"}`}`;
};
const text = (lines: (string | false | undefined)[]) => lines.filter((line): line is string => typeof line === "string").flatMap((line) => line.split("\n")).map(clean).join("\n");
const triggered = (runs: { lane: LaneRef; actions: BoardLaneAction[]; issues: Card[] }[]) =>
  runs.map((run) => `Ran ${run.lane.label} actions (${actions(run.actions)}) for ${cards(run.issues)}`);

export async function runViewCommand(command: string, args: string[], flags: Flags, ordered: [string, string][], context: {
  api: Api; host: string; workspace: string; readInput: (path: string) => Promise<string>; out: (data: unknown, human: string) => void;
  model: Model; format: Format;
}) {
  const { api, host, workspace, out, model, format } = context;
  const enc = encodeURIComponent;
  const views = viewOperations({
    request: (path, method, body) => api.request(path, method, body),
    issueUrl: (issue) => `${host}/w/${enc(issue.workspaceSlug || workspace)}/issues/${issue.number}`,
    viewUrl: (id) => `${host}/w/${enc(workspace)}/views/${enc(id)}`,
    projectUrl: (project) => `${host}/w/${enc(project.workspaceSlug || workspace)}/projects/${enc(project.slug)}`,
  });
  const id = command === "view list" || command === "view create" ? "" : viewTarget(args[0]!, host).id;
  const issues = () => ({ numbers: args.slice(1).map((raw) => Number(issueTarget(raw, host, workspace).number)) });
  const revision = flags.revision ? Number(flags.revision[0]) : undefined;
  const filters = async () => flags["filters-file"] ? filterInput(json(await context.readInput(flags["filters-file"][0]!), "filters-file")) : undefined;
  /** Rows and cards as complete issue objects (unreadable cards keep their reference). */
  async function complete<T extends { id: string }>(items: readonly T[]): Promise<(T & Partial<IssueObject>)[]> {
    if (!items.length) return [];
    const index = await model.index();
    const objects = new Map((await model.objects(items.flatMap((item) => index.byId.get(item.id) ?? []))).map((issue) => [issue.id, issue]));
    return items.map((item) => objects.has(item.id) ? { ...objects.get(item.id)!, ...item } : { ...item });
  }
  const readable = (items: Partial<IssueObject>[]) => items.filter((item): item is IssueObject => item.number !== undefined && item.author !== undefined);
  const rows = (items: Partial<IssueObject>[], extra?: Parameters<typeof issueTable>[2], indent = "") => {
    const shown = readable(items), hidden = items.length - shown.length;
    return [shown.length ? issueTable(shown, format, extra, { indent }) : undefined, hidden ? `${indent}${hidden} card(s) you cannot read.` : undefined].filter((line) => line !== undefined).join("\n");
  };
  const targetList = (raws: string[]): IssueTarget[] => raws.map((raw) => ({ number: Number(issueTarget(raw, host, workspace).number) }));
  try {
    switch (command) {
      case "view list": {
        const data = await views.list(flags.kind?.[0] as "board" | "canvas" | "table" | undefined);
        out(data, data.views.length ? table(["ID", "KIND", "VISIBILITY", "ACCESS", "REVISION", "NAME"],
          data.views.map((view) => [view.id, view.kind, view.visibility, view.access, view.revision, view.name])) : "No views.");
        return;
      }
      case "view create": {
        const data = await views.create({ name: flags.name![0]!, kind: flags.kind![0] as "board" | "canvas" | "table",
          visibility: flags.visibility?.[0] as "private" | "workspace" | undefined, filters: await filters(), search: flags.search?.[0] });
        out(data, text([`Created ${data.view.visibility} ${data.view.kind} view "${data.view.name}" (revision ${data.view.revision}).`, `ID: ${data.view.id}`, data.view.url]));
        return;
      }
      case "view edit": {
        const data = await views.update(id, { name: flags.name?.[0], visibility: flags.visibility?.[0] as "private" | "workspace" | undefined, expectedRevision: revision });
        out(data, text([`Updated ${data.view.visibility} ${data.view.kind} view "${data.view.name}" (revision ${data.view.revision}).`, data.view.url]));
        return;
      }
      case "view delete": {
        const data = await views.remove(id, revision);
        out(data, text([`Deleted ${data.deleted.kind} view "${data.deleted.name}". Issues and project boards are unchanged.`]));
        return;
      }
      case "view filter": {
        const data = await views.setFilters(id, { filters: await filters(), search: flags.search?.[0], expectedRevision: revision });
        out(data, text([`Saved filters of "${data.view.name}" (revision ${data.revision}).`, filterText(data.filters, data.search)]));
        return;
      }
      case "canvas view": {
        const data = await views.canvasGet(id);
        const issues = await complete(data.issues);
        out({ ...data, issues }, text([`${data.view.name} (canvas, ${data.view.visibility}, ${data.view.access}) revision ${data.revision}`, data.view.url, "",
          issues.length ? rows(issues, { header: "ROOT", cell: (issue) => (issue as { root?: boolean }).root ? "yes" : "", first: true }) : "No issues on this canvas.",
          data.hiddenIds.length ? `${data.hiddenIds.length} removed card(s) stay hidden.` : undefined]));
        return;
      }
      case "canvas place": {
        const positions = args.slice(1).map(placement).map((item) => ({ target: targetList([item.issue])[0]!, x: item.x, y: item.y }));
        const data = await views.canvasLayout(id, { positions });
        out(data, text([data.changed ? `Placed ${data.placed.map((item) => `!${item.number} at ${item.position.x},${item.position.y}`).join(", ")} on "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          data.notOnCanvas.length ? `Not on the canvas: ${targets(data.notOnCanvas)}` : undefined]));
        return;
      }
      case "canvas sides": {
        const changes: CanvasSideChanges = flags.reset ? { top: "none", right: "dependencies", bottom: "none", left: "dependents" }
          : Object.fromEntries(sides.flatMap((side) => flags[side] ? [[side, sideRoles[flags[side]![0]!]!]] : []));
        const data = await views.canvasLayout(id, { sides: { targets: targetList(args.slice(1)), changes } });
        const describeSides = (value: Record<string, string>) => sides.map((side) => `${side} ${value[side] ?? "none"}`).join(", ");
        out(data, text([data.changed ? `Saved arrow sides on "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          ...data.sides.map((item) => `!${item.number}: ${describeSides(item.sides)}`),
          data.notOnCanvas.length ? `Not on the canvas: ${targets(data.notOnCanvas)}` : undefined]));
        return;
      }
      case "canvas add": {
        const data = await views.canvasAdd(id, issues());
        out(data, text([data.changed ? `Added ${cards(data.added) || "no new roots"} to "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          data.alreadyRoots.length ? `Already roots: ${cards(data.alreadyRoots)}` : undefined,
          data.cardsAdded.length ? `Now shown: ${cards(data.cardsAdded)}` : undefined,
          data.notAdded?.length ? `Not added (no longer readable): ${cards(data.notAdded)}` : undefined,
          `${data.rootCount} root(s), ${data.issueCount} card(s).`]));
        return;
      }
      case "canvas remove": {
        const data = await views.canvasRemove(id, issues());
        out(data, text([data.changed ? `Removed ${cards(data.removed)} from "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          data.alsoRemoved.length ? `Also removed (no longer reached): ${cards(data.alsoRemoved)}` : undefined,
          data.notOnCanvas.length ? `Not on the canvas: ${targets(data.notOnCanvas)}` : undefined,
          `${data.rootCount} root(s), ${data.issueCount} card(s).`]));
        return;
      }
      case "table view": {
        const data = await views.tableGet(id, { limit: flags.limit ? Number(flags.limit[0]) : undefined, offset: flags.offset ? Number(flags.offset[0]) : undefined });
        const issues = await complete(data.issues);
        out({ ...data, issues }, text([`${data.view.name} (table, ${data.view.visibility}, ${data.view.access}) revision ${data.revision}: ${data.total} matching issue(s)`, data.view.url,
          filterText(data.filters, data.search), "",
          issues.length ? rows(issues) : "No matching issues.",
          data.nextOffset !== null ? `More: --offset ${data.nextOffset}` : undefined]));
        return;
      }
      case "board view": {
        const data = await views.boardGet(id, { lane: flags.lane?.[0], limit: flags.limit ? Number(flags.limit[0]) : undefined, offset: flags.offset ? Number(flags.offset[0]) : undefined });
        const all = await complete(data.lanes.flatMap((lane) => lane.cards));
        const byId = new Map(all.map((card) => [card.id, card]));
        const lanes = data.lanes.map((lane) => ({ ...lane, cards: lane.cards.map((card) => byId.get(card.id) ?? card) }));
        // One table per lane, with columns aligned across lanes.
        const blocks = issueGroups(lanes.map((lane) => readable(lane.cards)), format, { indent: "  " });
        out({ ...data, lanes }, text([
          `${data.view.name} (board, ${data.view.visibility}, ${data.view.access}) revision ${data.revision}`, data.view.url,
          filterText(data.filters, data.search),
          ...lanes.flatMap((lane, position) => ["",
            `${lane.label} [${lane.value}] ${lane.cardCount} card(s)${lane.hidden ? ", hidden" : ""}${lane.collapsed ? ", collapsed" : ""}${lane.mirrors.length ? `; mirrors ${mirrors(lane.mirrors)}` : ""}; actions: ${actions(lane.actions)}`,
            blocks[position] || undefined,
            lane.cards.length > readable(lane.cards).length ? `  ${lane.cards.length - readable(lane.cards).length} card(s) you cannot read.` : undefined,
            lane.nextOffset !== null ? `  More: --lane ${lane.value} --offset ${lane.nextOffset}` : undefined]),
          data.availableLanes.length ? `\nAvailable lanes: ${data.availableLanes.map((lane) => `${lane.label} [${lane.value}]`).join(", ")}` : undefined,
          ...data.projectSync.map((source) => `Syncs from ${source.project ? `${source.project.name} (${source.project.slug})${source.project.archived ? " [archived]" : ""}` : `unavailable project ${source.projectId}`}: ${source.mappings.map((mapping) => `${mapping.from.label ?? mapping.from.value} -> ${mapping.to.label}`).join(", ") || "no lanes mapped"}`),
        ]));
        return;
      }
      case "board sort": {
        const data = await views.boardSortLane(id, args[1]!);
        const cards = await complete(data.cards);
        out({ ...data, cards }, text([data.changed ? `Sorted ${data.lane.label} on "${data.view.name}" by rank (revision ${data.revision}).` : `${data.lane.label} on "${data.view.name}" is already sorted by rank.`,
          cards.length ? rows(cards) : "The lane is empty."]));
        return;
      }
      case "board add": {
        const data = await views.boardAdd(id, issues(), flags.lane?.[0]);
        out(data, text([data.changed ? `Added ${cards(data.added) || "nothing"} to ${data.lane.label} on "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          data.alreadyOnBoard.length ? `Already on the board: ${withLanes(data.alreadyOnBoard)}` : undefined,
          data.notAdded?.length ? `Not added: ${cards(data.notAdded)}` : undefined,
          ...triggered(data.triggered), ...projectMoves(data), data.alsoAdded.length ? `Also added: ${withLanes(data.alsoAdded)}` : undefined]));
        return;
      }
      case "board move": {
        const before = flags.before ? { number: Number(issueTarget(flags.before[0]!, host, workspace).number) } : undefined;
        const data = await views.boardMove(id, issues(), flags.lane![0]!, { before, position: flags.top ? "top" : undefined });
        out(data, text([data.changed ? `Moved ${cards(data.moved)} to ${data.lane.label} on "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          data.notOnBoard.length ? `Not on the board: ${targets(data.notOnBoard)}` : undefined,
          ...projectMoves(data),
          data.revertedBySync.length ? `Kept in place by project sync (their project placement did not move): ${withLanes(data.revertedBySync)}` : undefined,
          ...triggered(data.triggered), data.alsoAdded.length ? `Also added: ${withLanes(data.alsoAdded)}` : undefined]));
        return;
      }
      case "board remove": {
        const data = await views.boardRemove(id, issues());
        out(data, text([data.changed ? `Removed ${cards(data.removed) || "nothing"} from "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          data.notOnBoard.length ? `Not on the board: ${targets(data.notOnBoard)}` : undefined,
          data.stillOnBoard.length ? `Still synced from a project board: ${withLanes(data.stillOnBoard)}` : undefined]));
        return;
      }
      case "board lanes": {
        const data = await views.boardUpdateLanes(id, laneOperations(ordered));
        out(data, text([data.changed ? `Saved lanes of "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          ...data.operations.map((item) => `${item.op} ${item.from ? `${item.from} -> ` : ""}${item.lane.label} [${item.lane.value}]${item.position ? ` at ${item.position}` : ""}`),
          data.relocated.length ? `Relocated: ${withLanes(data.relocated)}` : undefined, "",
          table(["LANE", "VALUE", "CARDS", "FLAGS", "ACTIONS"], data.lanes.map((lane) => [lane.label, lane.value, lane.cardCount,
            [lane.hidden && "hidden", lane.collapsed && "collapsed", lane.mirrors.length > 0 && "mirrored"].filter(Boolean).join(","), actions(lane.actions)])),
          data.availableLanes.length ? `Available lanes: ${data.availableLanes.map((lane) => `${lane.label} [${lane.value}]`).join(", ")}` : undefined]));
        return;
      }
      case "board triggers": {
        const changes = [
          ...(flags.file ? triggerChanges(json(await context.readInput(flags.file[0]!), "file")) : []),
          ...(flags.clear ?? []).map((lane) => ({ lane, actions: [] })),
        ];
        const data = await views.boardSetTriggers(id, changes);
        out(data, text([data.changed ? `Saved lane triggers of "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          ...data.lanes.map((lane) => `${lane.label} [${lane.value}]: ${actions(lane.actions)} (was: ${actions(lane.previous)})`)]));
        return;
      }
      case "board sync": {
        const data = await views.boardUpdateSync(id, syncOperations(ordered));
        out(data, text([data.changed ? `Saved project sync of "${data.view.name}" (revision ${data.revision}).` : `No change to "${data.view.name}".`,
          ...(data.projectSync.length ? data.projectSync.map((source) => `Syncs from ${source.project?.slug ?? source.projectId}: ${source.mappings.map((mapping) => `${mapping.from.label ?? mapping.from.value} -> ${mapping.to.label}`).join(", ") || "no lanes mapped"}`) : ["No project sync."]),
          data.mirroredLanes.length ? `Mirrored lanes (moves also move issues on their project boards): ${data.mirroredLanes.map((lane) => `${lane.label} (${mirrors(lane.mirrors)})`).join("; ")}` : undefined,
          ...data.triggersChanged.map((item) => item.after ? `Limited trigger on mirrored lane ${item.lane.label} to this board: ${action(item.after)} (was: ${action(item.before)})`
            : `Removed trigger from mirrored lane ${item.lane.label}: ${action(item.before)}`),
          data.cardsAdded.length ? `Cards added: ${withLanes(data.cardsAdded)}` : undefined,
          data.cardsRemoved.length ? `Cards removed: ${withLanes(data.cardsRemoved)}` : undefined]));
        return;
      }
    }
  } catch (error) {
    if (error instanceof ViewOperationError) throw new CliError(error.message, error.kind === "usage" ? 2 : error.kind === "access" ? 4 : 1);
    throw error;
  }
}
