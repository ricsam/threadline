import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { directiveLinkResolver, findGithubDirectiveReferences, projectDirectiveText, visitDirectiveBlocks } from "../../shared/markdown-directives";
import type { GitHubPullReference } from "../../shared/github-pull-references";
export { githubPullReference, type GitHubPullReference } from "../../shared/github-pull-references";

const parser = unified().use(remarkParse).use(remarkGfm);

/** Unlike PR-body closing references, these may occur anywhere in prose.
 * Code, quotes, HTML (including container contents) and link labels never activate a directive.
 * `parsed` is `body`'s remark + GFM tree when the caller already has it; it is only read. */
export function closedByReferences(body: string, parsed?: unknown): GitHubPullReference[] {
  const refs = new Map<string, GitHubPullReference>();
  const tree = (parsed ?? parser.parse(body)) as ReturnType<typeof parser.parse>;
  const resolveLink = directiveLinkResolver(tree);
  visitDirectiveBlocks(tree, (block, html) => {
    for (const { reference: ref } of findGithubDirectiveReferences(projectDirectiveText(block, resolveLink, html).value)) {
      refs.set(`${ref.repository}:${ref.number}`, ref);
    }
  });
  return [...refs.values()];
}
