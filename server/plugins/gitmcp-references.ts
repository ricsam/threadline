import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { directiveLinkResolver, findGitMcpDirectiveReferences, projectDirectiveText, visitDirectiveBlocks } from "../../shared/markdown-directives";
import type { GitMcpChangeReference } from "../../shared/gitmcp-change-references";
export { gitMcpChangeReference, type GitMcpChangeReference } from "../../shared/gitmcp-change-references";

const parser = unified().use(remarkParse).use(remarkGfm);

/** `Closed by` directives naming a git-mcp merge or pull request, by the same prose rules as the
 * GitHub ones (see closedByReferences): code, quotes, HTML and link labels never activate one.
 * Each change appears once, by origin, repository and number, whatever kind its URL spells.
 * `parsed` is `body`'s remark + GFM tree when the caller already has it; it is only read. */
export function gitMcpClosedByReferences(body: string, parsed?: unknown): GitMcpChangeReference[] {
  const refs = new Map<string, GitMcpChangeReference>();
  const tree = (parsed ?? parser.parse(body)) as ReturnType<typeof parser.parse>;
  const resolveLink = directiveLinkResolver(tree);
  visitDirectiveBlocks(tree, (block, html) => {
    for (const { reference: ref } of findGitMcpDirectiveReferences(projectDirectiveText(block, resolveLink, html).value)) {
      const key = `${ref.origin}/${ref.repository}:${ref.number}`;
      if (!refs.has(key)) refs.set(key, ref);
    }
  });
  return [...refs.values()];
}
