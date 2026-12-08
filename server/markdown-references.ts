import { createHash } from "node:crypto";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { extractDependencyNumbers, type DependencyContext } from "../shared/issue-dependencies";
import { extractBacklinkNumbers } from "../shared/issue-backlinks";
import type { GitHubPullReference } from "../shared/github-pull-references";
import type { GitMcpChangeReference } from "../shared/gitmcp-change-references";
import { closedByReferences } from "./plugins/github-references";
import { gitMcpClosedByReferences } from "./plugins/gitmcp-references";

/** What the server derives from one issue body or comment. Frozen: shared by every caller. */
export interface MarkdownReferences {
  /** Explicit dependency directives (`Depends on !12`), as workspace-local issue numbers. */
  readonly dependencies: readonly number[];
  /** Every visible reference to an issue of the same workspace, dependencies included. */
  readonly backlinks: readonly number[];
  /** `Closed by <GitHub pull request URL>` directives. */
  readonly closing: readonly Readonly<GitHubPullReference>[];
  /** `Closed by <git-mcp merge or pull request URL>` directives, on any host: the git-mcp plugin
   * keeps those of its own server. */
  readonly changes: readonly Readonly<GitMcpChangeReference>[];
}

/**
 * Dependency graphs, backlinks, inherited deadlines and GitHub and git-mcp change linking all
 * read every issue body and comment of a workspace, and parsing that Markdown is
 * by far their most expensive step. One body is parsed once, for all of them,
 * and the result is kept until the body changes.
 *
 * Results depend only on the instance URL, the workspace slug and the text, and
 * entries are keyed by a SHA-256 digest of exactly those (an edit or a renamed
 * workspace is simply a new key). Digests keep memory per entry small and
 * independent of body size; a cryptographic digest means no body can be crafted
 * to collide with another's entry. Least recently used entries are evicted
 * beyond the bound, which holds every source of the largest graph the services
 * accept (10,000 issues and 100,000 comments) twice over: a full-workspace scan
 * never evicts what the next scan needs, as a smaller first-in-first-out cache
 * did once a workspace outgrew it.
 */
export const MARKDOWN_REFERENCE_CACHE_ENTRIES = 250_000;

const parser = unified().use(remarkParse).use(remarkGfm);
const cache = new Map<string, MarkdownReferences>();
const stats = { hits: 0, misses: 0 };

export function markdownReferences(body: string, context: DependencyContext): MarkdownReferences {
  // NUL cannot occur in an origin or a workspace slug, so the fields cannot run together.
  const key = createHash("sha256").update(context.baseUrl).update("\0").update(context.workspaceSlug).update("\0")
    .update(body).digest("base64url");
  const cached = cache.get(key);
  if (cached) {
    // Refresh recency: Map iteration order is insertion order.
    cache.delete(key);
    cache.set(key, cached);
    stats.hits++;
    return cached;
  }
  stats.misses++;
  // All extractors only read the tree, so one parse serves them all.
  const tree = parser.parse(body);
  const dependencies = Object.freeze(extractDependencyNumbers(body, context, tree));
  const value: MarkdownReferences = Object.freeze({
    dependencies,
    backlinks: Object.freeze(extractBacklinkNumbers(body, context, tree, dependencies)),
    closing: Object.freeze(closedByReferences(body, tree).map((reference) => Object.freeze(reference))),
    changes: Object.freeze(gitMcpClosedByReferences(body, tree).map((reference) => Object.freeze(reference))),
  });
  cache.set(key, value);
  if (cache.size > MARKDOWN_REFERENCE_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
  return value;
}

/** Cumulative cache counters, for tests and diagnostics. */
export function markdownReferenceStats() {
  return { ...stats, entries: cache.size };
}
