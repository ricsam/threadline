import type { ExternalLink } from "../../shared/plugins";
import { githubPullReference } from "../../shared/github-pull-references";
import { gitMcpChangeMarker, gitMcpChangeReference } from "../../shared/gitmcp-change-references";

/** More pull requests than this collapse into one badge with a menu. */
export const INLINE_PULL_REQUEST_LIMIT = 3;

/** How a pull request's badge shows its state; any other status keeps its own text. */
export type PullRequestState = "open" | "draft" | "merged" | "closed" | "other";
const STATES = new Map<string, PullRequestState>([["open", "open"], ["draft", "draft"], ["merged", "merged"], ["closed", "closed"]]);
/** Work still in progress first, like the r5d session badge's status. */
const STATE_ORDER: PullRequestState[] = ["open", "draft", "other", "merged", "closed"];

/** A pull request, or a git-mcp merge request: they look alike, and only their number's marker differs. */
export interface PullRequest {
  link: ExternalLink;
  /** Lowercase `owner/repository` of a GitHub pull request or git-mcp change; null for other hosts. */
  repository: string | null;
  /** Where the repository lives, such as github.com or a git-mcp server's host: repositories of the same name on two hosts differ. */
  host: string;
  /** Where it lives, for menus and tooltips: `owner/repository` as its URL spells it, or another host's name. */
  source: string;
  number: number | null;
  /** How its number is written: `#12`, or `!12` for a git-mcp merge request (shown as `MR !12`). */
  marker: "#" | "!";
  /** What it is called: a git-mcp merge request, or a pull request. */
  noun: "pull request" | "merge request";
  state: PullRequestState;
  /** The status text, such as "Merged". */
  status: string;
  /** The pull request's title, when its link carries one. */
  title: string;
  /** Badge text: `#12`, or `MR !12` for a merge request; `repo#12` (`MR repo!12`) when the issue's pull requests are in several repositories; `PR` without a number. */
  label: string;
}

/** Merge requests say so: git-mcp writes them `!12`, which Threadline also writes its own issues. */
const kindPrefix = (pull: Pick<PullRequest, "noun">) => pull.noun === "merge request" ? "MR " : "";
/** Its number as menus show it under its repository: `#12`, `MR !12`, or `PR` without one. */
export function pullRequestNumber(pull: PullRequest): string {
  return pull.number === null ? "PR" : `${kindPrefix(pull)}${pull.marker}${pull.number}`;
}

/** Pull requests come from the GitHub plugin (`pull:`), the git-mcp plugin (`change:`, merge requests too)
 * and from r5d sessions (`review:`); the server keeps one per GitHub PR. */
export function isPullRequestLink(link: ExternalLink): boolean {
  return (link.pluginId === "github" && link.externalId.startsWith("pull:"))
    || (link.pluginId === "gitmcp" && link.externalId.startsWith("change:"))
    || (link.pluginId === "r5d" && link.externalId.startsWith("review:"));
}

function hostOf(url: string) {
  try { return new URL(url).host; } catch { return "Other"; }
}

/** The repository and number of a GitHub pull request, or of a change the git-mcp plugin links. */
function reference(link: ExternalLink): Pick<PullRequest, "host" | "repository" | "number" | "marker" | "noun"> | null {
  const github = githubPullReference(link.url);
  if (github) return { host: "github.com", repository: github.repository, number: github.number, marker: "#", noun: "pull request" };
  const change = link.pluginId === "gitmcp" ? gitMcpChangeReference(link.url) : null;
  return change ? {
    host: hostOf(change.origin), repository: change.repository, number: change.number,
    marker: gitMcpChangeMarker(change.kind), noun: change.kind === "merge_request" ? "merge request" : "pull request",
  } : null;
}
/** What tells repositories apart: its host and name. */
const repositoryKey = (pull: PullRequest) => pull.repository === null ? null : `${pull.host}/${pull.repository}`;

/** The issue's pull requests in display order: by repository, newest first. */
export function pullRequests(links: readonly ExternalLink[]): PullRequest[] {
  const names = new Map<PullRequest, string>();
  const pulls = links.filter(isPullRequestLink).map((link) => {
    const found = reference(link);
    const status = link.status?.trim() || "Unknown";
    const pull: PullRequest = {
      link, repository: null, host: hostOf(link.url), number: null, marker: "#", noun: "pull request", ...(found ?? {}), source: hostOf(link.url),
      state: STATES.get(status.toLowerCase()) ?? "other", status, title: (link.title ?? "").trim(), label: "",
    };
    if (found) {
      // The reference is canonical and lowercase; show the repository as its URL spells it.
      const [owner, name] = new URL(link.url).pathname.split("/").filter(Boolean) as [string, string];
      pull.source = `${owner}/${name}`;
      names.set(pull, name);
    }
    return pull;
  });
  const repositories = new Set(pulls.flatMap((pull) => repositoryKey(pull) ?? []));
  const owners = new Set(pulls.flatMap((pull) => pull.repository ? [`${pull.host}/${pull.repository.split("/")[0]}`] : []));
  for (const pull of pulls)
    pull.label = pull.number === null ? "PR"
      : `${kindPrefix(pull)}${repositories.size < 2 ? "" : owners.size < 2 ? names.get(pull) : pull.source}${pull.marker}${pull.number}`;
  return pulls.sort((a, b) => Number(a.repository === null) - Number(b.repository === null)
    || (repositoryKey(a) ?? a.source.toLowerCase()).localeCompare(repositoryKey(b) ?? b.source.toLowerCase())
    || (b.number ?? 0) - (a.number ?? 0) || a.title.localeCompare(b.title));
}

/** Pull requests grouped by repository (or other host), keeping display order. */
export function pullRequestGroups(pulls: readonly PullRequest[]) {
  const groups = new Map<string, { source: string; pulls: PullRequest[] }>();
  for (const pull of pulls) {
    const key = repositoryKey(pull) ?? `host:${pull.source.toLowerCase()}`;
    const group = groups.get(key) ?? { source: pull.source, pulls: [] };
    group.pulls.push(pull);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => ({ key, ...group }));
}

/** Counts by status, most significant first; the first is what a collapsed badge shows. */
export function pullRequestSummary(pulls: readonly PullRequest[]) {
  const counts = new Map<string, { state: PullRequestState; status: string; count: number; tone: ExternalLink["tone"] }>();
  for (const pull of pulls) {
    const key = pull.status.toLowerCase();
    const entry = counts.get(key) ?? { state: pull.state, status: pull.status, count: 0, tone: pull.link.tone };
    entry.count++;
    counts.set(key, entry);
  }
  const parts = [...counts.values()].sort((a, b) =>
    STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.status.localeCompare(b.status));
  return { lead: parts[0]!, parts, text: parts.map((part) => `${part.count} ${part.status.toLowerCase()}`).join(", ") };
}

/** Tooltip text: `owner/repo#12 · Title · Merged` (`MR owner/repo!12` for a merge request). */
export function describePullRequest(pull: PullRequest): string {
  const reference = pull.number === null ? pull.source : `${kindPrefix(pull)}${pull.source}${pull.marker}${pull.number}`;
  return [reference, pull.title, pull.status].filter(Boolean).join(" · ");
}

/** What a list of them is called: merge requests when every one is (git-mcp), else pull requests. */
export function pullRequestNouns(pulls: readonly PullRequest[], short = false) {
  const merge = pulls.length > 0 && pulls.every((pull) => pull.noun === "merge request");
  return short ? (merge ? "MRs" : "PRs") : merge ? "merge requests" : "pull requests";
}
