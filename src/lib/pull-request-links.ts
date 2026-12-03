import type { ExternalLink } from "../../shared/plugins";
import { githubPullReference } from "../../shared/github-pull-references";

/** More pull requests than this collapse into one badge with a menu. */
export const INLINE_PULL_REQUEST_LIMIT = 3;

/** How a pull request's badge shows its state; any other status keeps its own text. */
export type PullRequestState = "open" | "draft" | "merged" | "closed" | "other";
const STATES = new Map<string, PullRequestState>([["open", "open"], ["draft", "draft"], ["merged", "merged"], ["closed", "closed"]]);
/** Work still in progress first, like the r5d session badge's status. */
const STATE_ORDER: PullRequestState[] = ["open", "draft", "other", "merged", "closed"];

export interface PullRequest {
  link: ExternalLink;
  /** Lowercase `owner/repository` of a GitHub pull request; null for other hosts. */
  repository: string | null;
  /** Where it lives, for menus and tooltips: `owner/repository` as its URL spells it, or another host's name. */
  source: string;
  number: number | null;
  state: PullRequestState;
  /** The status text, such as "Merged". */
  status: string;
  /** The pull request's title, when its link carries one. */
  title: string;
  /** Badge text: `#12`; `repo#12` when the issue's pull requests are in several repositories; `PR` without a number. */
  label: string;
}

/** Pull requests come from the GitHub plugin (`pull:`) and from r5d sessions (`review:`); the server keeps one per GitHub PR. */
export function isPullRequestLink(link: ExternalLink): boolean {
  return (link.pluginId === "github" && link.externalId.startsWith("pull:"))
    || (link.pluginId === "r5d" && link.externalId.startsWith("review:"));
}

function hostOf(url: string) {
  try { return new URL(url).host; } catch { return "Other"; }
}

/** The issue's pull requests in display order: by repository, newest first. */
export function pullRequests(links: readonly ExternalLink[]): PullRequest[] {
  const names = new Map<PullRequest, string>();
  const pulls = links.filter(isPullRequestLink).map((link) => {
    const reference = githubPullReference(link.url);
    const status = link.status?.trim() || "Unknown";
    const pull: PullRequest = {
      link, repository: reference?.repository ?? null, number: reference?.number ?? null, source: hostOf(link.url),
      state: STATES.get(status.toLowerCase()) ?? "other", status, title: (link.title ?? "").trim(), label: "",
    };
    if (reference) {
      // The reference is canonical and lowercase; show the repository as its URL spells it.
      const [owner, name] = new URL(link.url).pathname.split("/").filter(Boolean) as [string, string];
      pull.source = `${owner}/${name}`;
      names.set(pull, name);
    }
    return pull;
  });
  const repositories = new Set(pulls.flatMap((pull) => pull.repository ? [pull.repository] : []));
  const owners = new Set([...repositories].map((repository) => repository.split("/")[0]));
  for (const pull of pulls)
    pull.label = pull.number === null ? "PR"
      : repositories.size < 2 ? `#${pull.number}`
      : `${owners.size < 2 ? names.get(pull) : pull.source}#${pull.number}`;
  return pulls.sort((a, b) => Number(a.repository === null) - Number(b.repository === null)
    || (a.repository ?? a.source.toLowerCase()).localeCompare(b.repository ?? b.source.toLowerCase())
    || (b.number ?? 0) - (a.number ?? 0) || a.title.localeCompare(b.title));
}

/** Pull requests grouped by repository (or other host), keeping display order. */
export function pullRequestGroups(pulls: readonly PullRequest[]) {
  const groups = new Map<string, { source: string; pulls: PullRequest[] }>();
  for (const pull of pulls) {
    const key = pull.repository ?? `host:${pull.source.toLowerCase()}`;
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

/** Tooltip text: `owner/repo#12 · Title · Merged`. */
export function describePullRequest(pull: PullRequest): string {
  const reference = pull.number === null ? pull.source : `${pull.source}#${pull.number}`;
  return [reference, pull.title, pull.status].filter(Boolean).join(" · ");
}
