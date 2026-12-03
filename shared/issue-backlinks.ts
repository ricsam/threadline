import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { issueReference, matchIssueReferences } from "./issue-references";
import { extractDependencyNumbers } from "./issue-dependencies";
import type { IssueRelationship } from "./types";

export type IssueBacklink = IssueRelationship & { duplicate: boolean };
export interface IssueBacklinks { references: IssueBacklink[] }

const parser = unified().use(remarkParse).use(remarkGfm);
type Node = { type: string; value?: string; url?: string; identifier?: string; children?: Node[] };

/** Current visible Markdown references, expressed as workspace-local numbers.
 * The body is parsed once: its dependency directives are read from the same tree.
 * A caller that already has the remark + GFM tree, or the body's dependency
 * numbers, may pass them so neither is computed again. */
export function extractBacklinkNumbers(
  markdown: string,
  context: { baseUrl: string; workspaceSlug: string },
  parsed?: unknown,
  dependencyNumbers?: readonly number[],
): number[] {
  const tree = (parsed ?? parser.parse(markdown)) as Node;
  const definitions = new Map<string, string>();
  const collectDefinitions = (node: Node) => {
    if (node.type === "definition") definitions.set(node.identifier!, node.url!);
    for (const child of node.children ?? []) collectDefinitions(child);
  };
  collectDefinitions(tree);
  const origin = new URL(context.baseUrl).origin;
  // Include all explicit dependency edges, including comma-separated directives.
  const numbers = new Set(dependencyNumbers ?? extractDependencyNumbers(markdown, context, tree));
  const link = (href: string) => {
    if (!/^https?:\/\//i.test(href) && !/^\/(?!\/)/.test(href)) return;
    try {
      const url = new URL(href, origin), ref = issueReference(url.pathname);
      if (url.origin === origin && !url.username && !url.password && ref?.workspaceSlug === context.workspaceSlug)
        numbers.add(Number(ref.number));
    } catch { /* Not a URL. */ }
  };
  const visit = (node: Node) => {
    if (["code", "inlineCode", "html", "image", "imageReference", "definition"].includes(node.type)) return;
    if (node.type === "link" || node.type === "linkReference") {
      link(node.url ?? definitions.get(node.identifier!) ?? "");
      return; // A label is not a reference to its apparent number.
    }
    if (node.type === "text") {
      const prose = (node.value ?? "").replace(/(?:^|[\s([{])((?:https?:\/\/|\/w\/)[^\s<>]+)/gi, (_match, href: string) => {
        link(href.replace(/[.,;)}\]]+$/, ""));
        return " ";
      });
      for (const match of matchIssueReferences(prose)) numbers.add(Number(match.id));
    }
    // Unlike dependency directives, visible blockquoted prose counts here.
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return [...numbers].sort((a, b) => a - b);
}
