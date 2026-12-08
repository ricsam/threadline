import type { Database } from "bun:sqlite";
import { pluginRegistry } from "../../shared/plugins";
import { gitMcpChangeMarker, gitMcpChangeReference, gitMcpChangeUrl } from "../../shared/gitmcp-change-references";
import { PluginError, serviceUrl, type PluginContext, type PluginDefinition } from "./index";
import { changeTitle, closingReferences, repositoryStorage, type CodeHost, type LinkedChange, type RepositoryMapping } from "./repository-automation";

/**
 * The git-mcp plugin: GitHub's plugin for a self-hosted git-mcp server
 * (https://github.com/ricsam/git-mcp). It reads git-mcp's REST API with a
 * read-only personal access token, links the merge and pull requests that
 * `Closed by` directives name, and closes issues that merges into a mapped
 * repository's default branch resolve. It never writes to git-mcp.
 */
export type GitMcpMapping = RepositoryMapping;
/** git-mcp's ChangeRequestSummary, as far as the plugin reads it; `body` only in a single change. */
export type GitMcpChange = {
  id: string;
  number: number;
  kind: "merge_request" | "pull_request";
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  targetBranch: string;
  updatedAt: string;
  mergedAt: string | null;
  body?: string;
};
type Page<T> = { items: T[]; nextCursor: string | null };

/** The oldest git-mcp with what the plugin needs: lists of changes by last update (`sort=updated`) and by number (`number=`). */
export const GIT_MCP_MINIMUM_VERSION = "0.3.0";
/** Changes per list request, git-mcp's maximum. */
const PAGE = 100;

/** git-mcp's namespaces (user handles and group slugs) and repository names. */
const NAMESPACE = /^[a-z0-9](?:[a-z0-9]|[._-](?=[a-z0-9])){1,38}$/;
const REPOSITORY = /^[a-z0-9_.-]{1,100}$/;
function repositoryName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const [namespace, name, ...rest] = value.trim().toLowerCase().split("/");
  if (rest.length || !namespace || !name || !NAMESPACE.test(namespace) || !REPOSITORY.test(name)
    || /^[.-]/.test(name) || name.endsWith(".") || name.endsWith(".git") || name.includes("..")) return null;
  return `${namespace}/${name}`;
}
export function gitmcpMappings(values: Record<string, unknown>): GitMcpMapping[] {
  const rows = values.projects as GitMcpMapping[];
  if (!Array.isArray(rows)) throw new PluginError("Use git-mcp namespace/repository mappings, such as acme/api");
  return rows.map((row) => {
    const repository = repositoryName(row?.repository);
    if (!repository) throw new PluginError("Use git-mcp namespace/repository mappings, such as acme/api");
    return { ...row, repository };
  });
}

/** The server's origin: git-mcp serves the web app, the API and git from the root of its BASE_URL. */
export function gitmcpOrigin(c: Pick<PluginContext, "values" | "allowInsecureLocalhost">): string {
  const url = serviceUrl(String(c.values.baseUrl ?? ""), c.allowInsecureLocalhost);
  if (url.pathname !== "/") throw new PluginError("Use the git-mcp base URL without a path, such as https://git.example.com");
  return url.origin;
}

class GitMcpRetry extends Error { constructor(public delay: number) { super("git-mcp is unavailable or rate limited; polling will retry"); } }
/** A refusal that waiting does not fix: the settings check reports it, polling pauses with a generic status. */
class GitMcpRefused extends Error { constructor(public status: number) { super(`git-mcp answered ${status}`); } }
async function api<T>(c: PluginContext, path: string, options: { allowMissing?: boolean; anonymous?: boolean } = {}): Promise<T> {
  const response = await fetch(`${gitmcpOrigin(c)}${path}`, {
    headers: { Accept: "application/json", ...(options.anonymous ? {} : { Authorization: `Bearer ${c.values.token}` }) },
    redirect: "error", signal: AbortSignal.any([c.signal, AbortSignal.timeout(30000)]),
  });
  // A typo, deleted change or inaccessible repository must not block all other links.
  if (options.allowMissing && response.status === 404) { await response.body?.cancel(); return null as T; }
  if (!response.ok) {
    await response.body?.cancel();
    if ([401, 403, 404].includes(response.status)) throw new GitMcpRefused(response.status);
    const retry = Number(response.headers.get("retry-after"));
    throw new GitMcpRetry(Math.min(86400000, Math.max(60000, retry * 1000 || 0)));
  }
  return response.json() as Promise<T>;
}
const repositoryPath = (mapping: GitMcpMapping) => `/api/repos/${mapping.repository.split("/").map(encodeURIComponent).join("/")}`;

function validChange(change: GitMcpChange, number?: number): GitMcpChange {
  if (!change || typeof change.id !== "string" || !/^[A-Za-z0-9-]{1,100}$/.test(change.id)
      || !Number.isSafeInteger(change.number) || change.number <= 0 || (number !== undefined && change.number !== number)
      || !["merge_request", "pull_request"].includes(change.kind) || !["open", "closed", "merged"].includes(change.state)
      || typeof change.draft !== "boolean" || typeof change.title !== "string" || typeof change.targetBranch !== "string"
      || !Number.isFinite(Date.parse(change.updatedAt)) || (change.mergedAt !== null && !Number.isFinite(Date.parse(change.mergedAt)))
      || (change.state === "merged" && change.mergedAt === null) || (change.body !== undefined && typeof change.body !== "string"))
    throw new PluginError("Invalid git-mcp merge or pull request response");
  return change;
}
function validPage(page: Page<GitMcpChange>): Page<GitMcpChange> {
  if (!page || !Array.isArray(page.items) || (page.nextCursor !== null && typeof page.nextCursor !== "string"))
    throw new PluginError("Invalid git-mcp response");
  for (const change of page.items) validChange(change);
  return page;
}

const noun = (change: Pick<GitMcpChange, "kind">) => change.kind === "merge_request" ? "merge request" : "pull request";
/** A change as the plugin links it, at its web page on the server. */
function linked(c: PluginContext, mapping: GitMcpMapping, change: GitMcpChange): LinkedChange {
  const status = change.state === "merged" ? "Merged" : change.state === "closed" ? "Closed" : change.draft ? "Draft" : "Open";
  return {
    id: change.id, number: change.number, status, updatedAt: change.updatedAt, noun: noun(change),
    title: changeTitle(change.title, `${status} ${change.kind === "merge_request" ? "MR" : "PR"} ${gitMcpChangeMarker(change.kind)}${change.number}`),
    url: gitMcpChangeUrl(gitmcpOrigin(c), mapping.repository, change.kind, change.number),
  };
}

function host(c: PluginContext): CodeHost {
  // Read when first needed: a context is also made for plugins whose settings no longer check out.
  let origin: string | undefined;
  const server = () => origin ??= gitmcpOrigin(c);
  return {
    pluginId: "gitmcp", name: "git-mcp", externalPrefix: "change", updatedKey: "changeUpdated",
    directives: (references, mapping) => references.changes
      .filter((ref) => ref.origin === server() && ref.repository === mapping.repository).map((ref) => ref.number),
    linkNumber(url, mapping) {
      const ref = gitMcpChangeReference(url);
      return ref && ref.origin === server() && ref.repository === mapping.repository ? ref.number : null;
    },
  };
}
/** The plugin's privileged storage: links, closures and the automation actor of its workspace. */
export function gitmcpStorage(db: Database, c: PluginContext) {
  const storage = repositoryStorage(db, c, host(c));
  return {
    ...storage,
    link: (mapping: GitMcpMapping, issueId: string, change: GitMcpChange) => storage.link(mapping, issueId, linked(c, mapping, change)),
    closeIssue: (mapping: GitMcpMapping, issueId: string, change: GitMcpChange) => storage.closeIssue(mapping, issueId, { ...linked(c, mapping, change), status: "Merged" }),
  };
}

/**
 * Refresh the links of `mapping`'s linked changes (of one issue, or of the whole project): one
 * list request per 100 changes, by number, instead of one detail request each. `known` holds
 * changes this poll has already read.
 */
async function syncChangeLinks(c: PluginContext, mapping: GitMcpMapping, issueId: string | null = null, known = new Map<number, GitMcpChange>()) {
  const targets = c.gitmcp!.linkTargets(mapping, issueId);
  const wanted = [...targets.keys()].filter((number) => !known.has(number));
  for (let start = 0; start < wanted.length; start += PAGE) {
    const numbers = wanted.slice(start, start + PAGE);
    const page = validPage(await api<Page<GitMcpChange>>(c, `${repositoryPath(mapping)}/changes?state=all&number=${numbers.join(",")}&limit=${PAGE}`));
    for (const change of page.items) if (numbers.includes(change.number)) known.set(change.number, change);
  }
  for (const [number, issueIds] of targets) {
    const change = known.get(number);
    if (!change) continue;
    c.transaction(() => {
      for (const id of issueIds) c.gitmcp!.link(mapping, id, change);
    });
  }
}

/** What marks when a mapping started: merges before it never close issues. Includes the server,
 * so pointing the plugin at another git-mcp starts every mapping afresh. */
export const gitmcpActivationKey = (mapping: GitMcpMapping, values: Record<string, unknown>) => {
  let origin = "";
  try { origin = new URL(String(values.baseUrl ?? "")).origin; } catch { /* Checked on save. */ }
  return `${mapping.projectId}:${origin}/${mapping.repository}`;
};

export async function pollGitMcp(c: PluginContext) {
  const starts = c.get("mappingStarts") as Record<string, string> | undefined;
  for (const mapping of gitmcpMappings(c.values)) {
    c.gitmcp!.authorize(mapping.projectId);
    const since = starts?.[gitmcpActivationKey(mapping, c.values)];
    if (!since) continue;
    const repository = await api<{ fullName: string; defaultBranch: string }>(c, repositoryPath(mapping));
    if (repository.fullName?.toLowerCase() !== mapping.repository || typeof repository.defaultBranch !== "string" || !repository.defaultBranch)
      throw new PluginError("Invalid git-mcp repository response");
    const known = new Map<number, GitMcpChange>();
    // Exhaust pagination each pass. No high-water cursor: failures/reordering cannot drop merges.
    // Ordered by last update, and a merge updates its change, so the pass can stop once a whole
    // page predates activation.
    for (let cursor: string | null = null; ;) {
      const page = validPage(await api<Page<GitMcpChange>>(c, `${repositoryPath(mapping)}/changes?state=merged&sort=updated&limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`));
      for (const change of page.items) {
        known.set(change.number, change);
        if (change.state !== "merged" || !change.mergedAt || Date.parse(change.mergedAt) < Date.parse(since) || change.targetBranch !== repository.defaultBranch) continue;
        const receipt = `merge:${mapping.projectId}:${mapping.repository}:${change.id}`;
        if (c.get(receipt)) continue;
        // Only a single change carries its description, with any closing references.
        const detail = await api<GitMcpChange | null>(c, `${repositoryPath(mapping)}/changes/${change.number}`, { allowMissing: true });
        if (!detail) continue;
        validChange(detail, change.number);
        if (detail.id !== change.id || detail.state !== "merged") continue;
        const refs = closingReferences(detail.body ?? "", c.baseUrl);
        c.transaction(() => {
          c.gitmcp!.authorize(mapping.projectId);
          if (c.get(receipt)) return;
          // Manual directives are read again inside the mutation transaction.
          const issueIds = c.gitmcp!.references(mapping).get(change.number) ?? new Set<string>();
          for (const ref of refs) {
            const issueId = c.resolveIssue(ref.workspaceSlug, ref.number);
            if (issueId) issueIds.add(issueId);
          }
          for (const issueId of issueIds) c.gitmcp!.closeIssue(mapping, issueId, detail);
          c.set(receipt, { mergedAt: change.mergedAt, processedAt: new Date().toISOString() });
        });
      }
      if (!page.nextCursor || page.items.length < PAGE || page.items.every((change) => Date.parse(change.updatedAt) < Date.parse(since))) break;
      cursor = page.nextCursor;
    }
    await syncChangeLinks(c, mapping, null, known);
  }
  c.status("running");
}

async function delay(ms: number, signal: AbortSignal) {
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve(); };
    const timer = setTimeout(finish, ms); timer.unref(); signal.addEventListener("abort", finish, { once: true });
  });
}

/** Whether `version` (x.y.z, maybe with a suffix) is at least `minimum`. */
export function versionAtLeast(version: unknown, minimum: string): boolean {
  const parse = (value: string) => /^(\d+)\.(\d+)\.(\d+)/.exec(value)?.slice(1).map(Number);
  const have = typeof version === "string" ? parse(version) : undefined, need = parse(minimum)!;
  if (!have) return false;
  for (let index = 0; index < 3; index++) if (have[index] !== need[index]) return have[index]! > need[index]!;
  return true;
}

/** Why the settings cannot work, in words an administrator can act on. Never includes the token. */
async function checkSettings(c: PluginContext) {
  const origin = gitmcpOrigin(c);
  let config: { productName?: unknown; version?: unknown; baseUrl?: unknown };
  try { config = await api(c, "/api/config", { anonymous: true }); }
  catch (error) {
    if (error instanceof PluginError) throw error;
    throw new PluginError(`No git-mcp server answered at ${origin}. Check the git-mcp base URL.`);
  }
  if (!config || config.productName !== "git-mcp") throw new PluginError(`${origin} is not a git-mcp server. Check the git-mcp base URL.`);
  if (!versionAtLeast(config.version, GIT_MCP_MINIMUM_VERSION))
    throw new PluginError(`git-mcp ${typeof config.version === "string" ? config.version.slice(0, 40) : "(unknown version)"} at ${origin} is too old: the plugin needs git-mcp ${GIT_MCP_MINIMUM_VERSION} or newer.`);
  let reported: string | null = null;
  try { reported = new URL(String(config.baseUrl)).origin; } catch { /* Reported below. */ }
  if (reported !== origin) throw new PluginError(`This git-mcp server's address is ${reported ?? "unknown"}: use it as the git-mcp base URL, so that links and Closed by directives use the address people open.`);
  for (const mapping of gitmcpMappings(c.values)) {
    try {
      await api(c, repositoryPath(mapping));
      await api(c, `${repositoryPath(mapping)}/changes?state=merged&sort=updated&limit=1`);
    } catch (error) {
      if (error instanceof GitMcpRefused)
        throw new PluginError(error.status === 404
          ? `git-mcp has no repository ${mapping.repository} that the token's user can read.`
          : `git-mcp refused the token for ${mapping.repository}. Use a personal access token with the read scope, of a user who can read every mapped repository.`);
      throw error;
    }
  }
  if (!gitmcpMappings(c.values).length) {
    try { await api(c, "/api/me"); }
    catch (error) {
      if (error instanceof GitMcpRefused) throw new PluginError("git-mcp refused the token. Use a personal access token with the read scope.");
      throw error;
    }
  }
}

export const gitmcpPlugin: PluginDefinition = {
  ...pluginRegistry.find((p) => p.id === "gitmcp")!, defaults: { baseUrl: "", projects: [] }, publicFields: ["baseUrl", "projects"],
  repositories: { mappings: gitmcpMappings, activationKey: gitmcpActivationKey, poll: pollGitMcp },
  boundSecrets: [{ secret: "token", settings: ["baseUrl"], message: () => "Re-enter the git-mcp token when changing the git-mcp base URL" }],
  async hook(event, c) {
    if (!["issue.created", "issue.updated", "comment.created", "comment.updated"].includes(event.type)) return;
    // Content is committed before hooks run. Polling also recovers old directives
    // and transient failures, so linking never makes an issue/comment save fail.
    const projectId = c.gitmcp!.issueProject(event.issueId);
    const mapping = gitmcpMappings(c.values).find((mapping) => mapping.projectId === projectId);
    if (mapping) await syncChangeLinks(c, mapping, event.issueId);
  },
  check: checkSettings,
  async task(c) {
    let backoff = 60000;
    while (!c.signal.aborted) {
      let wait = 60000;
      try { await pollGitMcp(c); backoff = 60000; }
      catch (error) {
        if (c.signal.aborted) return;
        wait = error instanceof GitMcpRetry ? Math.max(backoff, error.delay) : backoff;
        backoff = Math.min(backoff * 2, 3600000);
        c.status("error", error instanceof GitMcpRefused
          ? "git-mcp refused the token or a mapped repository; check the token, repository mappings and automation actor access. Retrying automatically."
          : "git-mcp polling paused; check the base URL, token, repository mappings and automation actor access. Retrying automatically.");
      }
      await delay(wait, c.signal);
    }
  },
};
