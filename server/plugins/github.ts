import { pluginRegistry } from "../../shared/plugins";
import { issueReference } from "../../shared/issue-references";
import { PluginError, type PluginContext, type PluginDefinition } from "./index";

export type GitHubMapping = { projectId: string; repository: string };
export type GitHubPull = { id: number; number: number; title?: string; body: string | null; state: "open" | "closed"; draft?: boolean; merged_at: string | null; updated_at: string; base: { repo: { full_name: string }; ref: string } };
export function githubMappings(values: Record<string, unknown>): GitHubMapping[] {
  const rows = values.projects as GitHubMapping[];
  if (!Array.isArray(rows) || rows.some(r => !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/.test(r.repository) || r.repository.endsWith("/.") || r.repository.endsWith("/..")))
    throw new PluginError("Use GitHub owner/repository mappings");
  return rows.map(r => ({ ...r, repository: r.repository.toLowerCase() }));
}
class GitHubRetry extends Error { constructor(public delay: number) { super("GitHub is unavailable or rate limited; polling will retry"); } }
async function api<T>(c: PluginContext, path: string, allowMissing = false): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${c.values.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    redirect: "error", signal: AbortSignal.any([c.signal, AbortSignal.timeout(30000)]),
  });
  // A typo, deleted PR or inaccessible PR must not block all other links.
  if (allowMissing && response.status === 404) return null as T;
  if (!response.ok) {
    const retry = Number(response.headers.get("retry-after"));
    const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000 - Date.now();
    throw new GitHubRetry(Math.min(86400000, Math.max(60000, retry * 1000 || 0, reset || 0)));
  }
  return response.json() as Promise<T>;
}
/** One standalone directive with a canonical Threadline URL, outside fences/quotes/code. */
export function closingReferences(body: string, baseUrl: string) {
  const refs: { workspaceSlug: string; number: string }[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of body.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1]![0] === fence.char && marker[1]!.length >= fence.length && !marker[2]!.trim()) fence = null;
      continue;
    }
    if (marker && !(marker[1]![0] === "`" && marker[2]!.includes("`"))) {
      fence = { char: marker[1]![0]!, length: marker[1]!.length };
      continue;
    }
    const match = /^(?:closes?|closed|fix(?:es|ed)?|resolv(?:e|es|ed))\s+(\S+?)[.!]?\s*$/i.exec(line);
    if (!match) continue;
    const target = match[1]!;
    try {
      const url = new URL(target), base = new URL(baseUrl);
      if (url.username || url.password || url.search || url.hash) continue;
      if (url.origin === base.origin) {
        const ref = issueReference(url.pathname);
        if (ref) refs.push(ref);
      }
    } catch { /* Not a canonical URL. */ }
  }
  return refs;
}
function validPull(pull: GitHubPull, mapping: GitHubMapping, number = pull?.number) {
  if (!pull || !Number.isSafeInteger(pull.id) || pull.id <= 0 || !Number.isSafeInteger(pull.number) || pull.number <= 0 || pull.number !== number ||
      !["open", "closed"].includes(pull.state) || !Number.isFinite(Date.parse(pull.updated_at)) ||
      (pull.merged_at !== null && !Number.isFinite(Date.parse(pull.merged_at))) ||
      pull.base?.repo?.full_name?.toLowerCase() !== mapping.repository || typeof pull.base?.ref !== "string")
    throw new PluginError("Invalid GitHub pull request response");
  return pull;
}
async function syncPullLinks(c: PluginContext, mapping: GitHubMapping, issueId: string | null = null, known = new Map<number, GitHubPull>()) {
  for (const [number, issueIds] of c.github!.linkTargets(mapping, issueId)) {
    const pull = known.get(number) ?? await api<GitHubPull | null>(c, `/repos/${mapping.repository}/pulls/${number}`, true);
    if (!pull) continue;
    validPull(pull, mapping, number);
    c.transaction(() => {
      for (const id of issueIds) c.github!.linkPull(mapping, id, pull);
    });
  }
}
export async function pollGitHub(c: PluginContext) {
  const starts = c.get("mappingStarts") as Record<string, string> | undefined;
  for (const mapping of githubMappings(c.values)) {
    c.github!.authorize(mapping.projectId);
    const since = starts?.[`${mapping.projectId}:${mapping.repository}`];
    if (!since) continue;
    const repository = await api<{ full_name: string; default_branch: string }>(c, `/repos/${mapping.repository}`);
    if (repository.full_name?.toLowerCase() !== mapping.repository || typeof repository.default_branch !== "string" || !repository.default_branch)
      throw new PluginError("Invalid GitHub repository response");
    const known = new Map<number, GitHubPull>();
    // Exhaust pagination each pass. No high-water cursor: failures/reordering cannot drop events.
    // updated_at ordering permits stopping only once the whole page predates activation.
    for (let page = 1; ; page++) {
      const pulls = await api<GitHubPull[]>(c, `/repos/${mapping.repository}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
      if (!Array.isArray(pulls)) throw new PluginError("Invalid GitHub response");
      for (const pull of pulls) {
        validPull(pull, mapping);
        known.set(pull.number, pull);
        if (!pull.merged_at || !Number.isFinite(Date.parse(pull.merged_at)) || Date.parse(pull.merged_at) < Date.parse(since) || pull.base.repo.full_name.toLowerCase() !== mapping.repository || pull.base.ref !== repository.default_branch) continue;
        const receipt = `merge:${mapping.projectId}:${mapping.repository}:${pull.id}`;
        if (c.get(receipt)) continue;
        const refs = closingReferences(pull.body ?? "", c.baseUrl);
        c.transaction(() => {
          c.github!.authorize(mapping.projectId);
          if (c.get(receipt)) return;
          // Manual directives are read again inside the mutation transaction.
          const issueIds = c.github!.references(mapping).get(pull.number) ?? new Set<string>();
          for (const ref of refs) {
            const issueId = c.resolveIssue(ref.workspaceSlug, ref.number);
            if (issueId) issueIds.add(issueId);
          }
          for (const issueId of issueIds) c.github!.closeIssue(mapping, issueId, pull);
          c.set(receipt, { mergedAt: pull.merged_at, processedAt: new Date().toISOString() });
        });
      }
      if (pulls.length < 100 || pulls.every(p => Date.parse(p.updated_at) < Date.parse(since))) break;
    }
    await syncPullLinks(c, mapping, null, known);
  }
  c.status("running");
}
async function delay(ms: number, signal: AbortSignal) {
  if (signal.aborted) return;
  await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve(); };
    const timer = setTimeout(finish, ms); timer.unref(); signal.addEventListener("abort", finish, { once: true });
  });
}
export const githubPlugin: PluginDefinition = {
  ...pluginRegistry.find(p => p.id === "github")!, defaults: { projects: [] }, publicFields: ["projects"],
  async hook(event, c) {
    if (!["issue.created", "issue.updated", "comment.created", "comment.updated"].includes(event.type)) return;
    // Content is committed before hooks run. Polling also recovers old directives
    // and transient failures, so linking never makes an issue/comment save fail.
    const projectId = c.github!.issueProject(event.issueId);
    const mapping = githubMappings(c.values).find(mapping => mapping.projectId === projectId);
    if (mapping) await syncPullLinks(c, mapping, event.issueId);
  },
  async check(c) {
    for (const mapping of githubMappings(c.values)) {
      await api(c, `/repos/${mapping.repository}`);
      await api(c, `/repos/${mapping.repository}/pulls?state=closed&per_page=1`);
    }
  },
  async task(c) {
    let backoff = 60000;
    while (!c.signal.aborted) {
      let wait = 60000;
      try { await pollGitHub(c); backoff = 60000; }
      catch (error) {
        if (c.signal.aborted) return;
        wait = error instanceof GitHubRetry ? Math.max(backoff, error.delay) : backoff;
        backoff = Math.min(backoff * 2, 3600000);
        c.status("error", "GitHub polling paused; check token, repository mappings and automation actor access. Retrying automatically.");
      }
      await delay(wait, c.signal);
    }
  },
};
