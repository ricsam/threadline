import { LANES, type BoardLaneAction, type BoardSettings, type Project, type ProjectAccessRequest } from "../shared/types";
import { moveLaneTo, orderedLanes } from "../shared/board";
import { isLaneName } from "../shared/lane-names";
import { laneDefinitions, resolveBoardLane, setLaneTriggers, type LaneDefinition } from "../shared/saved-board-edits";
import { normalizeFilterInput } from "../shared/view-operations";
import { ViewOperationError } from "../shared/view-errors";
import { CliError, clean } from "./core";
import { findProject, type IssueObject, type Model, type Person, projectLane } from "./model";
import { describe, formatTime, grid, plural } from "./output";
import { issueGroups, issueTable, name, type Format } from "./render";
import { actions, filterInput, filterText, json, triggerChanges, type Spec } from "./views";

/** Project commands: the project page and its board, project setup (lanes, lane
 * actions, default filters, sorting) and personal pins, with the browser's checks. */
type Flags = Record<string, string[]>;
const laneFlags = ["create", "rename", "move", "delete", "hide", "show"];
export const projectSpecs: Record<string, Spec> = {
  "project list": { args: 0 },
  "project view": { values: ["limit"], args: 1 },
  "project board": { values: ["lane", "limit", "offset"], args: 1 },
  "project create": { values: ["name", "slug", "description", "description-file"], args: 0 },
  "project edit": { values: ["name", "description", "description-file", "revision"], args: 1 },
  "project archive": { values: ["revision"], args: 1 },
  "project restore": { values: ["revision"], args: 1 },
  "project lanes": { values: laneFlags, repeat: laneFlags, args: 1 },
  "project triggers": { values: ["file", "clear"], repeat: ["clear"], args: 1 },
  "project filters": { values: ["filters-file"], booleans: ["clear"], args: 1 },
  "project sort": { args: 2, usage: "project sort expects a project and a lane: project sort PROJECT LANE." },
  "project pin": { values: ["before"], args: 1 },
  "project unpin": { args: 1 },
  "project request-access": { values: ["message"], args: 1 },
  "project withdraw-request": { args: 1 },
};
export const PROJECT_HELP = `  project list
  project view PROJECT [--limit N]
  project board PROJECT [--lane LANE] [--limit N] [--offset N]
  project create --name NAME [--slug SLUG] [--description TEXT | --description-file PATH|-]
  project edit PROJECT [--name NAME] [--description TEXT | --description-file PATH|-] [--revision N]
  project archive|restore PROJECT [--revision N]
  project lanes PROJECT [--create NAME] [--rename LANE=NAME] [--move LANE=POSITION]
                        [--delete LANE] [--hide LANE] [--show LANE]
  project triggers PROJECT [--file PATH|-] [--clear LANE]
  project filters PROJECT (--filters-file PATH|- | --clear)
  project sort PROJECT LANE
  project pin PROJECT [--before PROJECT]
  project unpin PROJECT
  project request-access PROJECT [--message TEXT]
  project withdraw-request PROJECT`;
export const PROJECT_HELP_NOTES = `PROJECT is a project's slug from project list, or its name or short slug (its slug
without the random suffix of a generated slug: website for website-1a2b3c4d) when that
names exactly one project, ignoring case; otherwise the command fails and lists the
candidates. Project setup (lanes, triggers, filters) needs the project's owner or an
editor, as in the browser. Lane options repeat and are saved together in order. --hide
takes a lane off the board for everyone (its cards stay, hidden); --show puts it back.
project sort orders a lane by rank, highest first, for everyone. Default filters are a
filters file as for view filter, without project conditions; --clear restores the
application defaults. --revision N makes edit, archive and restore fail if the project
changed since revision N. Pins are yours alone. request-access asks the project's owner
(or, without one, the workspace's owners and administrators) to make you an editor;
they are notified and answer in the browser, where owners also add and remove editors.`;

const usage = (message: string): never => { throw new CliError(message, 2); };
const integer = (value: string, flag: string, min: number, max: number) => {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) usage(`--${flag} must be an integer from ${min} to ${max}.`);
  return Number(value);
};
export function validateProjectFlags(command: string, args: string[], flags: Flags) {
  const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  // A slug, name or short slug; project names have at most 100 characters.
  const reference = (value: string) => !!value.trim() && value.length <= 100;
  if (args[0] !== undefined && command !== "project create" && !reference(args[0])) usage("Expected a project: its slug from project list, or its name.");
  if (flags.slug && (!slug.test(flags.slug[0]!) || flags.slug[0]!.length > 70)) usage("--slug must be a project slug: lowercase letters, digits and single dashes.");
  if (flags.before && !reference(flags.before[0]!)) usage("--before must be a project: its slug from project list, or its name.");
  for (const key of [...laneFlags, "lane", "file", "filters-file", "clear", "description-file"]) if (flags[key]?.some((value) => !value.trim())) usage(`--${key} cannot be empty.`);
  if (flags.description && flags["description-file"]) usage("Use only one of --description and --description-file.");
  if (flags.description && flags.description[0]!.length > 10000) usage("--description must be at most 10000 characters.");
  if (flags.message && flags.message[0]!.length > 1000) usage("--message must be at most 1000 characters.");
  if (flags.revision) integer(flags.revision[0]!, "revision", 1, Number.MAX_SAFE_INTEGER);
  if (flags.limit) integer(flags.limit[0]!, "limit", 1, 1000);
  if (flags.offset) integer(flags.offset[0]!, "offset", 0, 1_000_000);
  if (command === "project create" && !flags.name) usage("project create requires --name.");
  if (command === "project edit" && !flags.name && !flags.description && !flags["description-file"]) usage("project edit requires --name and/or --description.");
  if (command === "project lanes" && !laneFlags.some((key) => flags[key])) usage("project lanes requires at least one lane option.");
  if (command === "project triggers" && !flags.file && !flags.clear) usage("project triggers requires --file and/or --clear.");
  if (command === "project filters" && !!flags["filters-file"] === !!flags.clear) usage("project filters requires exactly one of --filters-file and --clear.");
}

export type ProjectContext = {
  model: Model; args: string[]; flags: Flags; ordered: [string, string][]; format: Format;
  out: (data: unknown, human: string) => void; readInput: (path: string) => Promise<string>;
};
const enc = encodeURIComponent;
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;
const text = (lines: (string | false | undefined | null)[]) => lines.filter((line): line is string => typeof line === "string").join("\n");

type LaneSummary = { value: string; label: string; hidden: boolean; builtIn: boolean; actions: BoardLaneAction[]; cardCount: number; cards: IssueObject[]; nextOffset: number | null };
/** A project board's lanes in board order, then hidden lanes that still hold cards. */
async function boardLanes(model: Model, board: BoardSettings, page: { lane?: string; offset?: number; limit?: number } = {}) {
  const index = await model.index();
  const definitions = laneDefinitions(board);
  const shown = definitions.filter((lane) => lane.active || board.cards.some((card) => card.lane === lane.value));
  const selected = page.lane === undefined ? shown : shown.filter((lane) => lane.value === page.lane);
  const offset = page.offset ?? 0, limit = page.limit ?? 100;
  const members = new Map(selected.map((lane) => [lane.value, board.cards.filter((card) => card.lane === lane.value)]));
  const issues = [...members.values()].flatMap((cards) => cards.slice(offset, offset + limit)).flatMap((card) => index.byId.get(card.issueId) ?? []);
  const objects = new Map((await model.objects(issues)).map((issue) => [issue.id, issue]));
  const lanes: LaneSummary[] = selected.map((lane) => {
    const cards = members.get(lane.value)!;
    return { value: lane.value, label: lane.label, hidden: !lane.active, builtIn: lane.builtIn, actions: board.laneTriggers?.[lane.value] ?? [], cardCount: cards.length,
      cards: cards.slice(offset, offset + limit).flatMap((card) => objects.get(card.issueId) ?? []), nextOffset: limit && offset + limit < cards.length ? offset + limit : null };
  });
  return { lanes, available: definitions.filter((lane) => !lane.active && !board.cards.some((card) => card.lane === lane.value)).map(({ value, label, builtIn }) => ({ value, label, builtIn })) };
}
function laneText(lanes: LaneSummary[], format: Format, slug: string) {
  // One table per lane, with columns aligned across lanes.
  const blocks = issueGroups(lanes.map((lane) => lane.cards), format, { indent: "  " });
  return lanes.flatMap((lane, position) => ["",
    `${lane.label} [${lane.value}] ${plural(lane.cardCount, "card")}${lane.hidden ? ", hidden lane" : ""}; actions: ${actions(lane.actions)}`,
    blocks[position] || undefined,
    lane.nextOffset !== null ? `  More: threadline project board ${slug} --lane ${lane.value} --offset ${lane.nextOffset}` : undefined]);
}
async function pinned(model: Model): Promise<string[] | null> {
  try { return (await model.api.request<{ projectIds: string[] }>("/api/me/pinned-projects")).projectIds; }
  catch (error) { if (statusOf(error) === 404) return null; throw error; }
}
const projectState = (project: Project, person: (id: string) => Person) =>
  project.archivedAt ? `archived ${formatTime(project.archivedAt, true)}${project.archivedById ? ` by ${name(person(project.archivedById))}` : ""} (read-only)` : "active";
/** Your access and what it lets you do, as the project page says. Servers before 0.51.0 have no roles. */
const accessText = (project: Project) => [project.access ?? "none",
  project.projectRole === "owner" ? "you own it" : project.projectRole === "editor" ? "you are an editor" : undefined,
  project.canManageLanes ? "you manage its board" : undefined,
  project.editRequest ? `you asked for edit access ${formatTime(project.editRequest.createdAt, true)}` : undefined,
  project.pendingEditRequests ? `${plural(project.pendingEditRequests, "request")} for edit access to answer in the browser` : undefined,
].filter(Boolean).join("; ");

export async function runProjectCommand(command: string, context: ProjectContext) {
  const { model, args, flags, out, format } = context;
  const { api } = model;
  const one = (key: string) => flags[key]?.[0];
  // A slug, name or short slug: requests use the slug of the project it names.
  const reference = args[0]!;
  const object = (project: Project, pins?: string[] | null) => ({ ...project, url: model.projectUrl(project), ...(pins === undefined ? {} : { pinned: pins === null ? null : pins.includes(project.id) }) });
  const description = async () => flags.description ? one("description") : flags["description-file"] ? context.readInput(one("description-file")!) : undefined;

  switch (command) {
    case "project list": {
      const [projects, pins] = await Promise.all([model.projects(), pinned(model)]);
      const rows = projects.map((project) => object(project, pins));
      out({ projects: rows }, rows.length ? grid(["SLUG", "NAME", "ACCESS", "OPEN", "ISSUES", "PINNED", "ARCHIVED"],
        rows.map((project) => [project.slug, project.name, project.access ?? "-", project.openCount, project.issueCount, project.pinned === null ? "-" : project.pinned ? "yes" : "no", project.archivedAt ? "yes" : "no"]),
        { noHeaders: format.noHeaders, flex: 1 }) : "No projects.");
      return;
    }
    case "project view": case "project board": {
      const project = await model.project(reference);
      const [board, pins, person] = await Promise.all([model.board(project), pinned(model), model.people()]);
      const lane = flags.lane ? projectLane(board, one("lane")!, project, false).value : undefined;
      const view = command === "project view";
      const { lanes, available } = await boardLanes(model, board, { lane, offset: view ? 0 : Number(one("offset") ?? 0), limit: Number(one("limit") ?? (view ? 10 : 100)) });
      const cards = board.cards.length;
      const data = { project: { ...object(project, pins), creator: project.creatorId ? person(project.creatorId) : null }, board, lanes, availableLanes: available };
      const header = view ? describe([
        ["URL", model.projectUrl(project)],
        ["Description", project.description.trim() ? project.description.trim().split("\n") : "none"],
        ["State", projectState(project, person)],
        ["Access", accessText(project)],
        ["Owner", project.owner === undefined ? undefined : project.owner ? clean(project.owner.name) : "none"],
        ["Editors", project.editors === undefined ? undefined : project.editors.length ? project.editors.map((editor) => clean(editor.name)).join(", ") : "none"],
        ["Created", `${formatTime(project.createdAt, true)}${project.creatorId ? ` by ${name(person(project.creatorId))}` : ""}`],
        ["Issues", `${project.issueCount} you can see; ${project.openCount} open on the board outside done`],
        ["Pinned", pins === null ? undefined : pins.includes(project.id) ? "yes" : "no"],
        ["Default filters", board.defaultFilters ? filterText(board.defaultFilters).replace(/^Filters: /, "") : "application defaults"],
        ["Revision", String(project.revision)],
      ]) : `${data.project.url}\nDefault filters: ${board.defaultFilters ? filterText(board.defaultFilters).replace(/^Filters: /, "") : "application defaults"}`;
      out(data, text([`${clean(project.name)} (${project.slug})${view ? "" : " board"}`, header, "",
        `Board: ${plural(lanes.filter((item) => !item.hidden).length, "lane")}, ${plural(cards, "card")}`,
        ...laneText(lanes, format, project.slug).map((line) => line ?? undefined),
        available.length ? `\nLanes not on the board: ${available.map((item) => `${item.label} [${item.value}]`).join(", ")}` : undefined]));
      return;
    }
    case "project create": {
      const details = await description();
      const { project } = await api.request<{ project: Project }>("/api/projects", "POST", { name: one("name"), ...(flags.slug ? { slug: one("slug") } : {}), ...(details !== undefined ? { description: details } : {}) });
      out({ project: object(project) }, `Created project ${clean(project.name)} (${project.slug}).\n${model.projectUrl(project)}`);
      return;
    }
    case "project edit": case "project archive": case "project restore": {
      const current = await model.project(reference);
      const expectedRevision = flags.revision ? Number(one("revision")) : current.revision;
      const details = command === "project edit" ? await description() : undefined;
      const body = command === "project edit"
        ? { ...(flags.name ? { name: one("name") } : {}), ...(details !== undefined ? { description: details } : {}), expectedRevision }
        : { archived: command === "project archive", expectedRevision };
      if (command !== "project edit" && !!current.archivedAt === (command === "project archive") && !flags.revision) {
        out({ project: object(current) }, `${clean(current.name)} (${current.slug}) is already ${command === "project archive" ? "archived" : "active"}.`);
        return;
      }
      const { project } = await api.request<{ project: Project }>(`/api/projects/${enc(current.slug)}`, "PATCH", body);
      out({ project: object(project) }, command === "project edit" ? `Updated project ${clean(project.name)} (${project.slug}), revision ${project.revision}.\n${model.projectUrl(project)}`
        : command === "project archive" ? `Archived ${clean(project.name)} (${project.slug}). Its issues and board stay readable but read-only; restore it with threadline project restore ${project.slug}.`
        : `Restored ${clean(project.name)} (${project.slug}).`);
      return;
    }
    case "project lanes": {
      const project = await model.project(reference);
      const board = await model.board(project);
      const plan = laneOperations(board, context.ordered);
      const before = new Map(board.cards.map((card) => [card.issueId, card.lane]));
      const saved = (await api.request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board`, "PATCH", plan.patch)).board;
      const { lanes, available } = await boardLanes(model, saved, { limit: 0 });
      const relocated = saved.cards.filter((card) => plan.patch.deletedLanes.includes(before.get(card.issueId) ?? ""));
      const index = await model.index();
      out({ project: object(project), operations: plan.results, board: saved, lanes, availableLanes: available,
        relocated: relocated.map((card) => ({ ...(index.byId.get(card.issueId) ? model.ref(index.byId.get(card.issueId)!) : { id: card.issueId }), lane: card.lane })) }, text([
        `Saved lanes of the ${clean(project.name)} board.`,
        ...plan.results.map((item) => `${item.op} ${item.from ? `${item.from} -> ` : ""}${item.lane.label} [${item.lane.value}]${item.position ? ` at ${item.position}` : ""}`),
        relocated.length ? `Moved to ${orderedLanes([saved.lanes[0]!], saved.customLanes, saved.laneLabels)[0]?.label}: ${relocated.map((card) => index.byId.get(card.issueId) ? `!${index.byId.get(card.issueId)!.number}` : card.issueId).join(", ")}` : undefined, "",
        grid(["LANE", "VALUE", "CARDS", "HIDDEN", "ACTIONS"], lanes.map((lane) => [lane.label, lane.value, lane.cardCount, lane.hidden ? "yes" : "", actions(lane.actions)]), { noHeaders: format.noHeaders }),
        available.length ? `Lanes not on the board: ${available.map((item) => `${item.label} [${item.value}]`).join(", ")}` : undefined]));
      return;
    }
    case "project triggers": {
      const project = await model.project(reference);
      const board = await model.board(project);
      const changes = [...(flags.file ? triggerChanges(json(await context.readInput(one("file")!), "file")) : []), ...(flags.clear ?? []).map((lane) => ({ lane, actions: [] }))];
      let applied: ReturnType<typeof setLaneTriggers>;
      try { applied = setLaneTriggers({ ...board, projectSync: null }, changes); }
      catch (error) { if (error instanceof ViewOperationError) throw new CliError(error.message, 2); throw error; }
      const saved = (await api.request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board`, "PATCH", { lanes: board.lanes, laneTriggers: applied.laneTriggers })).board;
      const lanes = applied.results.map(({ lane, previous }) => ({ ...lane, previous, actions: saved.laneTriggers?.[lane.value] ?? [] }));
      out({ project: object(project), lanes, board: saved }, text([`Saved lane actions of the ${clean(project.name)} board.`,
        ...lanes.map((lane) => `${lane.label} [${lane.value}]: ${actions(lane.actions)} (was: ${actions(lane.previous)})`)]));
      return;
    }
    case "project filters": {
      const project = await model.project(reference);
      let filters = null;
      if (flags["filters-file"]) {
        const input = filterInput(json(await context.readInput(one("filters-file")!), "filters-file"));
        if (input.conditions?.some((condition) => condition.field === "project")) usage("Project board defaults cannot filter by project.");
        try { filters = normalizeFilterInput(input); }
        catch (error) { if (error instanceof ViewOperationError) throw new CliError(error.message, 2); throw error; }
      }
      const { board } = await api.request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board/default-filters`, "PATCH", { filters });
      out({ project: object(project), defaultFilters: board.defaultFilters ?? null, board }, text([
        filters ? `Saved default filters of the ${clean(project.name)} board.` : `The ${clean(project.name)} board uses the application defaults again.`,
        board.defaultFilters ? filterText(board.defaultFilters) : undefined]));
      return;
    }
    case "project sort": {
      const project = await model.project(reference);
      const lane = projectLane(await model.board(project), args[1]!, project);
      const { board } = await api.request<{ board: BoardSettings }>(`/api/projects/${enc(project.slug)}/board/lanes/${enc(lane.value)}/sort`, "POST", { by: "rank" });
      const { lanes } = await boardLanes(model, board, { lane: lane.value, limit: 1000 });
      out({ project: object(project), lane: lanes[0], board }, text([`Sorted ${lane.label} on the ${clean(project.name)} board by rank, highest first.`,
        lanes[0]?.cards.length ? issueTable(lanes[0].cards, format) : "The lane is empty."]));
      return;
    }
    case "project pin": case "project unpin": {
      const projects = await model.projects();
      const project = findProject(projects, reference, model.workspace);
      const beforeProject = flags.before ? findProject(projects, one("before")!, model.workspace) : undefined;
      const pin = command === "project pin";
      const { projectIds } = await api.request<{ projectIds: string[] }>(`/api/me/pinned-projects/${enc(project.id)}`, pin ? "PUT" : "DELETE",
        pin && beforeProject ? { beforeProjectId: beforeProject.id } : pin ? {} : undefined);
      const names = projectIds.map((id) => projects.find((item) => item.id === id)?.name ?? id);
      out({ project: object(project, projectIds), pinnedProjectIds: projectIds }, `${pin ? "Pinned" : "Unpinned"} ${clean(project.name)}. Pinned projects: ${names.length ? names.map(clean).join(", ") : "none"}.`);
      return;
    }
    case "project request-access": {
      const current = await model.project(reference);
      if (current.projectRole) usage(`You are already ${current.projectRole === "owner" ? "the owner" : "an editor"} of ${clean(current.name)}.`);
      if (current.editRequest) usage(`You already asked for edit access to ${clean(current.name)} (${formatTime(current.editRequest.createdAt, true)}); withdraw it with threadline project withdraw-request ${current.slug}.`);
      const { request, project } = await api.request<{ request: ProjectAccessRequest; project: Project }>(`/api/projects/${enc(current.slug)}/access-requests`, "POST", { message: one("message") ?? "" });
      out({ project: object(project), request }, `Asked for edit access to ${clean(project.name)}. ${project.owner ? `${clean(project.owner.name)} was` : "The workspace's owners and administrators were"} notified; you get a notification when they answer.`);
      return;
    }
    case "project withdraw-request": {
      const current = await model.project(reference);
      if (!current.editRequest) usage(`You have no pending request for edit access to ${clean(current.name)}.`);
      const { project } = await api.request<{ project: Project }>(`/api/projects/${enc(current.slug)}/access-requests/${enc(current.editRequest!.id)}`, "DELETE");
      out({ project: object(project) }, `Withdrew your request for edit access to ${clean(project.name)}.`);
      return;
    }
  }
}

/** Ordered lane edits of a project board, saved as one board update like Manage lanes. */
function laneOperations(board: BoardSettings, ordered: [string, string][]) {
  let lanes = [...board.lanes];
  let customLanes = [...board.customLanes];
  const laneLabels: Record<string, string> = { ...(board.laneLabels ?? {}) };
  const persisted = new Set([...LANES, ...board.customLanes].map((lane) => lane.value));
  const deleted = new Set<string>();
  const results: { op: string; lane: { value: string; label: string }; from?: string; position?: number }[] = [];
  const layout = () => ({ lanes, customLanes, laneLabels });
  const find = (reference: string, active?: boolean): LaneDefinition => {
    try { return resolveBoardLane(layout(), reference, { active, exclude: deleted }); }
    catch (error) { if (error instanceof ViewOperationError) throw new CliError(error.message, 2); throw error; }
  };
  const checkName = (name: string, except?: string) => {
    if (!isLaneName(name)) usage(`Invalid lane name ${JSON.stringify(name)}: lane names start with a lowercase letter and use lowercase letters, digits and single dashes, at most 60 characters.`);
    if (laneDefinitions(layout()).some((lane) => lane.value !== except && lane.label.toLowerCase() === name.toLowerCase())) usage(`A lane named ${JSON.stringify(name)} already exists on this board.`);
  };
  const pair = (value: string, form: string) => {
    const index = value.indexOf("=");
    if (index <= 0 || index === value.length - 1) usage(`Use ${form}.`);
    return [value.slice(0, index), value.slice(index + 1)] as const;
  };
  for (const [key, value] of ordered) {
    if (!laneFlags.includes(key)) continue;
    if (key === "create") {
      checkName(value);
      if (customLanes.length >= 30) usage("A board supports at most 30 custom lanes.");
      const lane = { value: `custom_${crypto.randomUUID()}`, label: value };
      customLanes = [...customLanes, lane];
      lanes = [...lanes, lane.value];
      results.push({ op: "create", lane, position: lanes.length });
      continue;
    }
    if (key === "rename") {
      const [reference, label] = pair(value, "--rename LANE=NAME");
      const lane = find(reference);
      checkName(label, lane.value);
      const base = [...LANES, ...customLanes].find((item) => item.value === lane.value)!.label;
      // New lanes carry their name; saved lanes are renamed through display labels.
      if (!persisted.has(lane.value)) customLanes = customLanes.map((item) => item.value === lane.value ? { ...item, label } : item);
      else if (label === base) delete laneLabels[lane.value];
      else laneLabels[lane.value] = label;
      results.push({ op: "rename", lane: { value: lane.value, label }, from: lane.label });
      continue;
    }
    if (key === "move") {
      const [reference, position] = pair(value, "--move LANE=POSITION");
      const lane = find(reference, true);
      lanes = moveLaneTo(lanes, lane.value, integer(position, "move position", 1, 100) - 1);
      results.push({ op: "move", lane: { value: lane.value, label: lane.label }, position: lanes.indexOf(lane.value) + 1 });
      continue;
    }
    const lane = find(value, key === "hide");
    const reference = { value: lane.value, label: lane.label };
    if (key === "delete") {
      if (lane.active && lanes.length === 1) usage("Keep at least one lane on the board.");
      const template = LANES.find((item) => item.value === lane.value);
      if (template && laneDefinitions(layout()).some((item) => item.value !== lane.value && item.label.toLowerCase() === template.label))
        usage(`Rename the other ${template.label} lane before deleting this default lane.`);
      lanes = lanes.filter((item) => item !== lane.value);
      customLanes = customLanes.filter((item) => item.value !== lane.value);
      delete laneLabels[lane.value];
      if (persisted.has(lane.value)) deleted.add(lane.value);
    } else if (key === "hide") {
      if (lanes.length === 1) usage("Keep at least one lane on the board.");
      lanes = lanes.filter((item) => item !== lane.value);
    } else {
      if (lane.active) usage(`Lane ${JSON.stringify(lane.label)} is already on the board.`);
      lanes = [...lanes, lane.value];
    }
    results.push({ op: key, lane: reference, ...(key === "show" ? { position: lanes.length } : {}) });
  }
  return { results, patch: { lanes, customLanes, laneLabels, deletedLanes: [...deleted] } };
}
