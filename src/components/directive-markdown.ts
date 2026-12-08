import { findDirectiveHighlights, findIgnoredDirectives, ignoredDirectiveReason, type DirectiveHighlight, type DirectiveNode } from "../../shared/markdown-directives";

type Node = DirectiveNode & {
  children?: Node[];
  data?: { hName: string; hProperties: { className: string[]; title: string } };
};

export const directiveTitle = (kind: DirectiveHighlight["kind"]) => kind === "dependency"
  ? "Dependency directive — links accessible published issues in this workspace"
  : kind === "gitmcp"
    ? "git-mcp directive — links a merge or pull request when the project's git-mcp integration is configured for that server"
    : "GitHub directive — links a pull request when the project's GitHub integration is configured";

/** A directive keyword to mark: an effective one, or one an open HTML element hides. */
export type DirectiveMark = { node: DirectiveNode; start: number; end: number; className: string; title: string };

export function directiveMarks(tree: DirectiveNode): DirectiveMark[] {
  return [
    ...findDirectiveHighlights(tree).map(match => ({ ...match, className: "directive-keyword", title: directiveTitle(match.kind) })),
    ...findIgnoredDirectives(tree).flatMap(ignored => ignored.highlights.map(match => ({ ...match, className: "directive-ignored", title: ignoredDirectiveReason(ignored) }))),
  ];
}

/** Run before other inline transforms, preserving formatting and link destinations. */
export function remarkDirectives() {
  return (tree: Node) => {
    const matches = new Map<DirectiveNode, DirectiveMark[]>();
    for (const match of directiveMarks(tree)) {
      const list = matches.get(match.node) ?? [];
      list.push(match);
      matches.set(match.node, list);
    }
    const walk = (node: Node) => {
      if (!node.children) return;
      node.children = node.children.flatMap(child => {
        const highlights = matches.get(child);
        if (!highlights) { walk(child); return [child]; }
        const text = child.value ?? "";
        const parts: Node[] = [];
        let offset = 0;
        for (const match of highlights.sort((a, b) => a.start - b.start)) {
          if (offset < match.start) parts.push({ type: "text", value: text.slice(offset, match.start) });
          parts.push({
            type: "directive",
            data: { hName: "span", hProperties: { className: [match.className], title: match.title } },
            children: [{ type: "text", value: text.slice(match.start, match.end) }],
          });
          offset = match.end;
        }
        if (offset < text.length) parts.push({ type: "text", value: text.slice(offset) });
        return parts;
      });
    };
    walk(tree);
  };
}
