import { r5dIssueWorkItem, type ExternalLink, type R5dManualLink } from "../../shared/plugins";
import type { Issue } from "../../shared/types";
import { CliError, MCP_TIMEOUT_MS, clean, runProgram, type ProgramResult } from "../core";
import { displayRemote, repositoryKey, sameRepository } from "../git";
import { describe } from "../output";
import { findProjects, listMappings } from "./remotes";
import type { CliPlugin, Flags, PluginCommandContext } from "./types";

/** The r5d plugin's commands, `threadline plugin otti …` (or by its ID, `plugin r5d …`): link
 * Octomerge work to issues (an agent's own session by default, shown on the session in
 * Octomerge through otti), and its project mappings. */
type Links = { links: R5dManualLink[]; r5d: { baseUrl: string; team: string } | null };
type Target = { sessionId: string } | { url: string };
type Mapping = { projectId: string; remote: string; defaultBranch: string };

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const enc = encodeURIComponent;
const usage = (message: string): never => { throw new CliError(message, 2); };
/** OTTI_NAME, a variable Octomerge sets in agents' shells, or R5D_NAME when that is unset: its name
 * on workers and installations from before Octomerge renamed its variables. The value and the
 * variable it came from; undefined when neither is set. */
function shellVariable(name: "SESSION_ID" | "BASE_URL"): { variable: string; value: string } | undefined {
  for (const variable of [`OTTI_${name}`, `R5D_${name}`]) {
    const value = process.env[variable];
    if (value) return { variable, value };
  }
  return undefined;
}
const ownSession = () => shellVariable("SESSION_ID")?.value;
const linksPath = (issue: Pick<Issue, "id">) => `/api/issues/${enc(issue.id)}/r5d-links`;

function mappings(settings: Record<string, unknown> | null): Mapping[] {
  const rows = Array.isArray(settings?.projects) ? settings.projects as unknown[] : [];
  return rows.filter((row): row is Mapping => !!row && typeof row === "object" && typeof (row as Mapping).projectId === "string"
    && typeof (row as Mapping).remote === "string" && typeof (row as Mapping).defaultBranch === "string")
    .map((row) => ({ projectId: row.projectId, remote: displayRemote(row.remote), defaultBranch: row.defaultBranch }));
}

/** ISSUE, and at most one of --session and --url; without them, your own session. */
function validateTarget(args: string[], flags: Flags) {
  const issue = args[0]!;
  if (!/^!?[1-9]\d*$/.test(issue) && !/^https?:/i.test(issue)) usage(`Expected an issue number, !NUMBER or issue URL, not ${JSON.stringify(issue)}.`);
  if (flags.session && flags.url) usage("Use only one of --session and --url.");
  const session = flags.session?.[0];
  if (session !== undefined && (session.length > 200 || !SESSION_ID.test(session))) usage("--session takes an Octomerge session ID, such as your own OTTI_SESSION_ID.");
  const url = flags.url?.[0];
  if (url !== undefined && (!url.trim() || url.length > 4096)) usage("--url takes a session or branch URL from the team's pages in Octomerge.");
  if (!flags.session && !flags.url) {
    const own = shellVariable("SESSION_ID");
    if (!own) return usage("Pass --session ID or --url URL: OTTI_SESSION_ID is not set, so there is no session of your own.");
    if (own.value.length > 200 || !SESSION_ID.test(own.value)) usage(`${own.variable} is not an Octomerge session ID; pass --session ID.`);
  }
}
function target(flags: Flags): Target {
  return flags.url ? { url: flags.url[0]!.trim() } : { sessionId: flags.session?.[0] ?? ownSession()! };
}
/** A session target that is the agent's own session, whose work items otti can change. */
const own = (linkTo: Target): linkTo is { sessionId: string } => "sessionId" in linkTo && linkTo.sessionId === ownSession();

/** The session ID of a /t/TEAM/s/SESSION link. */
function sessionIdOf(url: string): string | null {
  try {
    const match = /\/s\/([^/]+)$/.exec(new URL(url).pathname);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch { return null; }
}
const href = (value: string) => { try { return new URL(value).href; } catch { return value; } };
const isTarget = (link: Pick<R5dManualLink, "url">, linkTo: Target) =>
  "sessionId" in linkTo ? sessionIdOf(link.url) === linkTo.sessionId : link.url === href(linkTo.url);
const linkText = (link: R5dManualLink) => `${link.kind} ${clean(link.title)}`;
const targetText = (linkTo: Target) => "sessionId" in linkTo ? `session ${linkTo.sessionId}${own(linkTo) ? " (your session)" : ""}` : clean(linkTo.url);

/** The Octomerge badges the issue shows now: branches, sessions and the pull requests Octomerge reported. */
async function badgesOf(context: PluginCommandContext, issue: Pick<Issue, "id">) {
  const { links } = await context.model.api.request<{ links: ExternalLink[] }>(`/api/issues/${enc(issue.id)}/external-links`);
  return links.filter((link) => link.pluginId === "r5d");
}
const badgeLines = (badges: ExternalLink[]) => badges.flatMap((link) => [
  `${clean(link.title)}${link.status ? ` (${clean(link.status)})` : ""}  ${clean(link.url)}`,
  ...(link.r5d?.sessions ?? []).map((session) => `  Octomerge session ${clean(session.title)} (${clean(session.status)})`),
]);
/** The issue's canonical URL, which Threadline matches Octomerge work items against. */
const canonicalUrl = (context: PluginCommandContext, issue: Issue) => `${context.baseUrl}/w/${enc(issue.workspaceSlug || context.model.workspace)}/issues/${issue.number}`;
const issueSummary = (context: PluginCommandContext, issue: Issue) => ({ id: issue.id, number: issue.number, title: issue.title, url: canonicalUrl(context, issue) });

const failure = (result: ProgramResult) => result.timedOut ? "it timed out" : clean(result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`).slice(0, 500);
/** Runs Octomerge's CLI as otti or, only when there is no otti, as r5dctl, its name in agents'
 * shells from before 2026-11-20. A failing otti is reported, never retried as r5dctl. Null when
 * neither is installed; otherwise the command that ran and its result. */
async function octomerge(args: string[]): Promise<{ command: string; result: ProgramResult } | null> {
  for (const command of ["otti", "r5dctl"]) {
    const result = await runProgram(command, args, { timeoutMs: 60_000 });
    if (result) return { command, result };
  }
  return null;
}
const origin = (value: string) => { try { return new URL(value).origin; } catch { return value; } };
/** The server's refusal of a session ID that its team's feed does not have: `Session ID is not
 * shared with the Octomerge team "TEAM"`, with the workspace's own name for the service, or
 * with "the r5d team" from earlier servers. */
const UNSHARED = /Session \S+ is not shared with the .+ team "/;

/** --share exposes the session's whole transcript to the team: first check what the link
 * itself needs (a write key, edit access, an active project), so a refused link shares nothing. */
async function linkable(context: PluginCommandContext, issue: Issue) {
  const nothing = "Nothing was shared or linked.";
  const [{ key }, projects] = await Promise.all([context.model.me(), context.model.projects()]);
  if (key && !key.scopes.includes("write")) throw new CliError(`Linking needs a read-and-write key, and this key is read-only. ${nothing}`, 4);
  if (issue.access !== "full") throw new CliError(`You cannot edit !${issue.number}, so you cannot link work to it. ${nothing}`, 4);
  const project = issue.projectId ? projects.find((item) => item.id === issue.projectId) : undefined;
  if (project?.archivedAt) throw new CliError(`!${issue.number} belongs to the archived project ${clean(project.name)}; restore it before linking work. ${nothing}`, 1);
}

/** --share: share the session read-only with the team the workspace's plugin follows, before linking. */
async function share(context: PluginCommandContext, sessionId: string, issue: Issue): Promise<string> {
  await linkable(context, issue);
  const values = context.settings;
  const service = values && typeof values.team === "string" && typeof values.baseUrl === "string" ? { team: values.team, baseUrl: values.baseUrl }
    : (await context.model.api.request<Links>(linksPath(issue))).r5d;
  if (!service?.team) throw new CliError("The workspace's Octomerge plugin follows no team, so there is no team to share with. Nothing was shared or linked.", 1);
  // Never share a transcript with a same-named team of another Octomerge deployment.
  const here = shellVariable("BASE_URL")?.value;
  if (here && origin(here) !== origin(service.baseUrl))
    throw new CliError(`This session runs on ${clean(origin(here))}, but the workspace's Octomerge plugin follows ${clean(origin(service.baseUrl))}. Nothing was shared or linked.`, 1);
  const run = await octomerge(["share", "session", sessionId, `--team=${service.team}`]);
  if (!run) throw new CliError("--share needs otti, which is not installed here. Share the session with the team in Octomerge, then link it without --share. Nothing was linked.", 1);
  if (run.result.code !== 0) throw new CliError(`${run.command} could not share the session with Octomerge team ${clean(service.team)}: ${failure(run.result)}. Nothing was linked.`, 1);
  return service.team;
}

/** How Octomerge shows the issue on your own session: add or remove its work item with otti.
 * Returns whether that happened, a warning when otti is missing, or a failure and the command that failed. */
async function workItem(sessionId: string, change: "add" | "remove", item: ReturnType<typeof r5dIssueWorkItem>) {
  const fields = change === "add" ? [`--label=${clean(item.label)}`, `--short-label=${clean(item.shortLabel)}`, `--title=${clean(item.title)}`, `--icon=${item.icon}`] : [];
  const run = await octomerge(["-s", sessionId, "session", "work-items", change, `--url=${item.url}`, ...fields]);
  if (!run) return { done: false, warning: `otti is not installed here, so the session's work items in Octomerge are unchanged` };
  return run.result.code === 0 ? { done: true } : { done: false, command: run.command, failure: failure(run.result) };
}

async function link(context: PluginCommandContext) {
  const { model, flags } = context;
  const linkTo = target(flags);
  const { issue } = await model.issue(context.args[0]!);
  const shared = flags.share && "sessionId" in linkTo ? await share(context, linkTo.sessionId, issue) : null;
  // The server waits up to 15 seconds for a session shared moments ago to reach Threadline,
  // so this request gets the time MCP tool calls get instead of the 15-second default.
  let result: Links;
  try { result = await model.api.request<Links>(linksPath(issue), "POST", linkTo, false, { timeout: MCP_TIMEOUT_MS }); }
  catch (error) {
    if (error instanceof CliError && !flags.share && "sessionId" in linkTo && UNSHARED.test(error.message))
      throw new CliError(`${error.message} Or run this command again with --share, which shares the session first.`, error.code);
    throw error;
  }
  const { links, r5d } = result;
  const badges = await badgesOf(context, issue);
  const summary = issueSummary(context, issue);
  const item = r5dIssueWorkItem({ url: summary.url, workspaceSlug: issue.workspaceSlug || model.workspace, number: issue.number, title: issue.title });
  const shown = own(linkTo) && !flags["no-work-item"] ? await workItem(linkTo.sessionId, "add", item) : { done: false };
  const linked = links.find((candidate) => isTarget(candidate, linkTo));
  context.out({ issue: summary, r5d, links, badges, workItem: item, shared: shared === null ? null : { team: shared }, workItemAdded: shown.done }, [
    `Linked Octomerge ${linked ? linkText(linked) : targetText(linkTo)} to !${issue.number} ${clean(issue.title)}.`,
    summary.url,
    shared !== null ? `Shared the session read-only with Octomerge team ${clean(shared)} first.` : undefined,
    shown.done ? `The session shows the issue in Octomerge as ${clean(item.label)}.` : undefined,
  ].filter((line) => line !== undefined).join("\n"));
  if ("warning" in shown && shown.warning) console.error(`threadline: warning: ${shown.warning}.`);
  if ("failure" in shown && shown.failure) throw new CliError(`Linked the session to !${issue.number}, but ${shown.command} could not add the issue to the session's work items: ${shown.failure}. Linking again changes nothing, so the command can be retried.`, 1);
}

async function unlink(context: PluginCommandContext) {
  const { model, flags } = context;
  const linkTo = target(flags);
  const { issue } = await model.issue(context.args[0]!);
  const before = (await model.api.request<Links>(linksPath(issue))).links;
  const { links, r5d } = await model.api.request<Links>(linksPath(issue), "DELETE", linkTo);
  const removed = before.filter((link) => !links.some((item) => item.url === link.url));
  const summary = issueSummary(context, issue);
  const item = r5dIssueWorkItem({ url: summary.url, workspaceSlug: issue.workspaceSlug || model.workspace, number: issue.number, title: issue.title });
  // Otherwise the session's work item would keep associating it with the issue.
  const hidden = own(linkTo) && !flags["no-work-item"] ? await workItem(linkTo.sessionId, "remove", item) : { done: false };
  context.out({ issue: summary, r5d, links, removed, workItemRemoved: hidden.done }, [
    removed.length ? `Removed the manual link to Octomerge ${removed.map(linkText).join(", ")} from !${issue.number} ${clean(issue.title)}.`
      : `!${issue.number} had no manual link to Octomerge ${targetText(linkTo)}; no link was removed.`,
    hidden.done ? "Removed the issue from the session's work items in Octomerge." : undefined,
    `Remaining manual links: ${links.length}. Work launched from the issue stays linked.`,
  ].filter((line) => line !== undefined).join("\n"));
  if ("warning" in hidden && hidden.warning) console.error(`threadline: warning: ${hidden.warning}.`);
  if ("failure" in hidden && hidden.failure) throw new CliError(`Removed the manual link, but ${hidden.command} could not remove the issue from the session's work items: ${hidden.failure}.`, 1);
}

async function links(context: PluginCommandContext) {
  const { model } = context;
  const { issue } = await model.issue(context.args[0]!);
  const [{ links, r5d }, badges] = await Promise.all([model.api.request<Links>(linksPath(issue)), badgesOf(context, issue)]);
  const summary = issueSummary(context, issue);
  context.out({ issue: summary, r5d, links, badges }, [`!${issue.number} ${clean(issue.title)}`, describe([
    ["URL", summary.url],
    ["Octomerge", r5d ? `team ${clean(r5d.team)} at ${clean(r5d.baseUrl)}` : "not configured"],
    ["Manual links", links.length ? links.map((link) => `${linkText(link)} (${link.available ? "available" : "unavailable: not shared with the team now"})  ${clean(link.url)}`) : "none"],
    ["Badges", badges.length ? badgeLines(badges) : "none"],
  ])].join("\n"));
}

const remote = { header: "REMOTE", cell: (mapping: Mapping) => mapping.remote };
const branch = { header: "BRANCH", cell: (mapping: Mapping) => mapping.defaultBranch };
const issueFirst = (args: string[]) => args.slice(0, 1);

export const r5dCli: CliPlugin = {
  id: "r5d",
  spelling: "otti",
  notes: `plugin otti link links Octomerge work to an issue so the issue shows its status, like
Link Octomerge work in the browser: your own session (OTTI_SESSION_ID, or R5D_SESSION_ID
in older shells) unless --session or --url names another session or a branch. Threadline
sees only work shared read-only with the Octomerge team the workspace's plugin follows,
and waits up to 15 seconds for a session shared moments ago; --share first shares the
session with that team (otti share session). Linking your own session also adds the issue
to its work items with otti, so Octomerge shows the issue on the session; unlink removes
both, and --no-work-item leaves the work items alone. Without otti, as in agents' shells
from before 2026-11-20, link and unlink run r5dctl instead. Work launched from an issue
stays linked. links shows an issue's manual links and Octomerge badges.
project and mappings read the plugin's project mappings (git remote, default branch);
project fails (exit 1) when no mapping names REMOTE or a remote of the checkout.
The same commands run as plugin r5d, by the plugin's ID.`,
  commands: [
    {
      name: "link",
      synopsis: "ISSUE [--session ID | --url URL] [--share] [--no-work-item]",
      summary: "Link an Octomerge session (your own by default) or branch to an issue, and show the issue on your session in Octomerge.",
      spec: { values: ["session", "url"], booleans: ["share", "no-work-item"], args: 1, usage: "plugin otti link expects one issue: plugin otti link ISSUE." },
      issueTargets: issueFirst,
      validate(args, flags) {
        validateTarget(args, flags);
        if (flags.share && flags.url) usage("--share shares a session: link it by --session or as your own session, not by --url.");
      },
      run: link,
    },
    {
      name: "unlink",
      synopsis: "ISSUE [--session ID | --url URL] [--no-work-item]",
      summary: "Remove a manual Octomerge link from an issue (your own session by default), and the issue from your session's work items.",
      spec: { values: ["session", "url"], booleans: ["no-work-item"], args: 1, usage: "plugin otti unlink expects one issue: plugin otti unlink ISSUE." },
      issueTargets: issueFirst,
      validate: validateTarget,
      run: unlink,
    },
    {
      name: "links",
      synopsis: "ISSUE",
      summary: "An issue's manual links to Octomerge work, its Octomerge badges and the team the workspace's plugin follows.",
      spec: { args: 1, usage: "plugin otti links expects one issue: plugin otti links ISSUE." },
      issueTargets: issueFirst,
      validate(args) { if (!/^!?[1-9]\d*$/.test(args[0]!) && !/^https?:/i.test(args[0]!)) usage(`Expected an issue number, !NUMBER or issue URL, not ${JSON.stringify(args[0])}.`); },
      run: links,
    },
    {
      name: "project",
      synopsis: "[REMOTE]",
      summary: "The projects a git remote maps to: REMOTE, or the remotes of the git checkout in the current directory.",
      spec: { args: [0, 1], usage: "plugin otti project takes at most one remote." },
      tabular: true,
      needsSettings: true,
      run: (context) => findProjects(context, {
        mappings: mappings(context.settings),
        matches: (mapping, key) => { const mapped = repositoryKey(mapping.remote); return !!mapped && sameRepository(mapped, key); },
        columns: [branch],
        hint: "threadline plugin otti mappings lists the project mappings you can read.",
      }),
    },
    {
      name: "mappings",
      synopsis: "",
      summary: "Every project mapping you can read: each mapped project with its git remote and default branch.",
      spec: { args: 0 },
      tabular: true,
      needsSettings: true,
      run: (context) => listMappings(context, mappings(context.settings), [remote, branch], `No project mappings you can read in workspace ${context.model.workspace}.`),
    },
  ],
};
