import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { findIgnoredDirectives, ignoredDirectiveReason, type DirectiveNode } from "../shared/markdown-directives";
import { gitMcpChangeUrl } from "../shared/gitmcp-change-references";
import { markdownReferences } from "./markdown-references";

export const directiveInstructions = " Markdown directives in BOTH issue bodies and comments have effects: Depends on, Dependencies, Child-Issues, Blocked by or Blockers anywhere in a prose line (or introducing a following Markdown list) add dependencies on workspace-local !numbers. These dependency phrases are case-insensitive, need no colon, and apply to references after the phrase, not earlier mentions. Closed by followed by a canonical https://github.com/owner/repo/pull/123 URL requests PR linking and closure on a later qualifying default-branch merge, only when the GitHub plugin of the issue's workspace is enabled and maps its project's repository. Closed by followed by a git-mcp merge or pull request URL (https://GIT-MCP-HOST/namespace/repo/merge-requests/12 or .../pulls/12) does the same when the workspace's git-mcp plugin is enabled for that server and maps the repository. Code spans, code blocks, blockquotes and HTML examples do not count. An open HTML element hides every directive after it until it closes, so write tag-like placeholders such as <label> or <host> in code spans; one written in prose that never closes hides nothing, but a tag on a line of its own hides the rest of the body or comment. Directive-like text an open HTML element hides is listed in ignored, with the reason. Remove directives at every source to cancel them: issue_update for the body, issue_comment_update/delete for comments you may edit. Removing a closing directive does not reopen an already closed issue or erase a saved PR status link; a PR-body closing directive can independently close it. Directive reports describe parsed source text, not confirmation that a referenced issue is visible or a plugin link/closure has completed.";

const parser = unified().use(remarkParse).use(remarkGfm);

/** Directive-like text that an open HTML element hides, for the author to fix. */
export function ignoredDirectives(body: string) {
  if (!body.includes("<")) return [];
  return findIgnoredDirectives(parser.parse(body) as DirectiveNode).map((ignored) => ({
    kind: ignored.kind === "dependency" ? "dependency" as const : "closingPullRequest" as const,
    text: ignored.text,
    ...(ignored.line === undefined ? {} : { line: ignored.line }),
    reason: ignoredDirectiveReason(ignored),
  }));
}

export function parseDirectives(body: string, context: { baseUrl: string; workspaceSlug: string }) {
  const references = markdownReferences(body, context);
  const ignored = ignoredDirectives(body);
  return {
    dependencyNumbers: [...references.dependencies],
    // GitHub pull requests, then git-mcp merge and pull requests (on any host: whether it is the
    // workspace's git-mcp server is the plugin's concern).
    closingPullRequests: [
      ...references.closing.map((ref) => ({ ...ref, url: `https://github.com/${ref.repository}/pull/${ref.number}` })),
      ...references.changes.map((ref) => ({ repository: ref.repository, number: ref.number, url: gitMcpChangeUrl(ref.origin, ref.repository, ref.kind, ref.number) })),
    ],
    // Only present when something is ignored, keeping receipts compact.
    ...(ignored.length ? { ignored } : {}),
  };
}

/** Source-level deltas, not graph deltas: another body/comment may retain a directive. */
export function directiveChanges(before: string, after: string, context: { baseUrl: string; workspaceSlug: string }) {
  const previous = parseDirectives(before, context), current = parseDirectives(after, context);
  return {
    ...current,
    dependenciesAdded: current.dependencyNumbers.filter((n) => !previous.dependencyNumbers.includes(n)),
    dependenciesRemoved: previous.dependencyNumbers.filter((n) => !current.dependencyNumbers.includes(n)),
    closingPullRequestsAdded: current.closingPullRequests.filter((r) => !previous.closingPullRequests.some((p) => p.url === r.url)),
    closingPullRequestsRemoved: previous.closingPullRequests.filter((r) => !current.closingPullRequests.some((p) => p.url === r.url)),
  };
}
