import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { issueReference } from "./issue-references";
import { titleHeading } from "./issue-content";
import type { Issue, IssueRelationship } from "./types";
import type { CanvasSidesByIssue } from "./canvas-sides";
import { createDirectiveHtmlState, dependencyAlias as alias, directiveBarrier, projectDirectiveText, type DirectiveNode as Node } from "./markdown-directives";

export interface IssueDependencies {
  dependencies: IssueRelationship[];
  dependents: IssueRelationship[];
}
export interface DependencyCanvasPosition { x: number; y: number }
export interface DependencyCanvasState {
  rootIds: string[];
  hiddenIds: string[];
  positions: Record<string, DependencyCanvasPosition>;
  /** Arrow sides of cards that differ from the default (see `shared/canvas-sides.ts`).
   * Responses always include it; a save that omits it keeps the saved sides. */
  sides?: CanvasSidesByIssue;
  revision: number;
}
export interface DependencyCanvasEdge { source: string; target: string }
export interface DependencyCanvasResponse {
  canvas: DependencyCanvasState;
  issues: Issue[];
  edges: DependencyCanvasEdge[];
}

const parser = unified().use(remarkParse).use(remarkGfm);

/** Append only missing workspace-local references, preserving the original body
 * and title even when unfinished Markdown would swallow a trailing directive. */
export function appendIssueDependencies(
  body: string,
  title: string,
  numbers: number[],
  context: { baseUrl: string; workspaceSlug: string },
  commentNumbers: Iterable<number> = [],
): string {
  if (numbers.some((number) => !Number.isSafeInteger(number) || number < 1))
    throw new Error("Dependencies require positive workspace-local issue numbers");
  const bodyNumbers = extractDependencyNumbers(body, context);
  const existing = new Set([...bodyNumbers, ...commentNumbers]);
  const missing = [...new Set(numbers)].filter((number) => !existing.has(number));
  if (!missing.length) return body;
  const paragraph = `Depends on: ${missing.map((number) => `!${number}`).join(" ")}`;
  const required = new Set([...bodyNumbers, ...missing]);
  const containsAll = (value: string) => {
    const parsed = new Set(extractDependencyNumbers(value, context));
    return [...required].every((number) => parsed.has(number));
  };
  const appended = `${body}\n\n${paragraph}\n`;
  if (containsAll(appended)) return appended;
  // End the directive before the original Markdown: a leading list must not
  // accidentally become more prerequisites of the inserted paragraph.
  const prefix = `${paragraph}\n\n<!-- -->\n\n`;
  const heading = /^(?:[ \t]*\r?\n)* {0,3}#{1,6}[ \t]+[^\r\n]*(?:\r?\n|$)/.exec(body);
  if (heading) {
    const inserted = `${heading[0]}\n\n${prefix}${body.slice(heading[0].length)}`;
    if (containsAll(inserted)) return inserted;
  }
  return `${titleHeading(title)}\n\n${prefix}${body}`;
}

/** Workspace-local numbers, not internal IDs. Only explicit dependency directives
 * count; code, HTML and quoted examples never become graph edges. A caller that
 * already parsed `markdown` with remark + GFM may pass that tree to avoid parsing
 * it again. */
export function extractDependencyNumbers(markdown: string, context: DependencyContext, tree?: unknown): number[] {
  return [...new Set(scanDependencyDirectives(markdown, context, tree).references.map((reference) => reference.number))].sort((a, b) => a - b);
}

export interface DependencyContext { baseUrl: string; workspaceSlug: string }
/** A prose block's directive text after bare canonical issue URLs became ` !number `. */
export interface DependencyProjection {
  value: string;
  /** The projection before URL replacement, with its text and link segments. */
  raw: ReturnType<typeof projectDirectiveText>;
  /** URL replacements: `[start,end)` in `value` replaced `[rawStart,rawEnd)` of `raw.value`. */
  urls: { start: number; end: number; rawStart: number; rawEnd: number; url: string }[];
}
/** A directive keyword's line; a following Markdown list may inherit it. */
export interface DependencyKeywordLine {
  block: Node;
  line: number;
  /** Innermost containing list item, or null outside lists. */
  item: Node | null;
  cell: boolean;
}
/** One active reference, located within its block's projected text. */
export interface DependencyReference {
  number: number;
  block: Node;
  projection: DependencyProjection;
  /** Offset and length of `!number` within `projection.value`. */
  index: number;
  length: number;
  /** Line index within the block's trimmed projected text. */
  line: number;
  /** After a keyword on the same line, or anywhere on a line of an inheriting list item. */
  kind: "keyword" | "list";
  /** For list lines: the keyword line the list inherits from. */
  header: DependencyKeywordLine | null;
  item: Node | null;
  cell: boolean;
}
export interface DependencyScan {
  tree: Node;
  references: DependencyReference[];
  keywords: DependencyKeywordLine[];
  /** Each list that inherits a keyword line, in document order. */
  lists: { header: DependencyKeywordLine; list: Node }[];
}

const referencePattern = /(?:^|[\s,;([{])!([1-9]\d*)(?![\p{L}\p{N}\p{M}_-]|\.\d)/gu;
const proseUrlPattern = /https?:\/\/[^\s<>\u0000]+/gi;

/** The single source of truth for which references are dependencies, also used
 * to edit them in place. Only explicit dependency directives count. `parsed` is
 * `markdown`'s remark + GFM tree when the caller already has it; it is only read. */
export function scanDependencyDirectives(markdown: string, context: DependencyContext, parsed?: unknown): DependencyScan {
  const tree = (parsed ?? parser.parse(markdown)) as Node;
  const definitions = new Map<string, string>();
  for (const node of tree.children ?? []) if (node.type === "definition") definitions.set(node.identifier!, node.url!);
  const origin = new URL(context.baseUrl).origin;
  const linkNumber = (href: string): string => {
    // Only canonical absolute URLs from this instance/workspace are accepted.
    if (!/^https?:\/\//i.test(href)) return directiveBarrier;
    try {
      const url = new URL(href), ref = issueReference(url.pathname);
      return url.origin === origin && ref?.workspaceSlug === context.workspaceSlug && !url.username && !url.password
        ? ` !${ref.number} ` : directiveBarrier;
    } catch { return directiveBarrier; }
  };
  const html = createDirectiveHtmlState(tree);
  const project = (node: Node): DependencyProjection => {
    const raw = projectDirectiveText(node, (link) => linkNumber(link.url ?? definitions.get(link.identifier!) ?? ""), html);
    const urls: DependencyProjection["urls"] = [];
    let value = "", last = 0;
    for (const match of raw.value.matchAll(proseUrlPattern)) {
      value += raw.value.slice(last, match.index);
      const url = match[0].replace(/[.,;]+$/, ""), replacement = linkNumber(url);
      urls.push({ start: value.length, end: value.length + replacement.length, rawStart: match.index!, rawEnd: match.index! + match[0].length, url });
      value += replacement;
      last = match.index! + match[0].length;
    }
    return { value: value + raw.value.slice(last), raw, urls };
  };
  const references: DependencyReference[] = [];
  const keywords: DependencyKeywordLine[] = [];
  const lists: DependencyScan["lists"] = [];
  type Meta = Omit<DependencyReference, "number" | "projection" | "index" | "length">;
  const collect = (projection: DependencyProjection, from: number, to: number, meta: Meta) => {
    for (const match of projection.value.slice(from, to).matchAll(referencePattern)) {
      const number = Number(match[1]);
      if (!Number.isSafeInteger(number)) continue;
      const length = match[1]!.length + 1;
      references.push({ ...meta, number, projection, index: from + match.index! + match[0].length - length, length });
    }
  };
  // Mirrors `plain(node).trim().split(/\r?\n/)`, keeping offsets into the projection.
  const lines = (value: string) => {
    const lead = value.length - value.trimStart().length, trimmed = value.trim();
    const result: { start: number; text: string }[] = [];
    let start = 0;
    for (const match of trimmed.matchAll(/\r?\n/g)) {
      result.push({ start: lead + start, text: trimmed.slice(start, match.index) });
      start = match.index! + match[0].length;
    }
    result.push({ start: lead + start, text: trimmed.slice(start) });
    return result;
  };
  const visitBlocks = (nodes: Node[], inherited: DependencyKeywordLine | null, item: Node | null, cell = false) => {
    let followingList = inherited;
    let inheritedActive = inherited;
    for (const node of nodes) {
      if (node.type === "html") { html.track(node); followingList = null; inheritedActive = null; continue; }
      if (["blockquote", "code", "definition"].includes(node.type)) { followingList = null; inheritedActive = null; continue; }
      if (node.type === "list") {
        let recorded = false;
        for (const child of node.children ?? []) {
          // An unclosed HTML container inside an item ends inheritance for later items.
          const header = followingList && !html.active ? followingList : null;
          if (header && !recorded) { lists.push({ header, list: node }); recorded = true; }
          visitBlocks(child.children ?? [], header, child);
        }
        // Adjacent lists with different markers (- / +) are separate AST nodes.
        continue;
      }
      if (node.type === "table") {
        // Cells are independent prose blocks, not one concatenated directive.
        for (const row of node.children ?? []) for (const tableCell of row.children ?? []) visitBlocks([tableCell], null, item, true);
        followingList = null;
        inheritedActive = null;
        continue;
      }
      const projection = project(node);
      if (node.type === "heading") {
        followingList = null;
        for (const [index, line] of lines(projection.value).entries()) {
          const match = alias.exec(line.text);
          const keyword = { block: node, line: index, item, cell };
          if (match) {
            keywords.push(keyword);
            collect(projection, line.start + match.index + match[0].length, line.start + line.text.length, { block: node, line: index, kind: "keyword", header: null, item, cell });
          }
          followingList = match ? keyword : null;
        }
        continue;
      }
      for (const [index, line] of lines(projection.value).entries()) {
        const text = line.text.trim(), lead = line.start + line.text.length - line.text.trimStart().length;
        const match = alias.exec(text);
        if (match) {
          const keyword = { block: node, line: index, item, cell };
          keywords.push(keyword);
          collect(projection, lead + match.index + match[0].length, lead + text.length, { block: node, line: index, kind: "keyword", header: null, item, cell });
          followingList = keyword;
        } else {
          if (inheritedActive) collect(projection, line.start, line.start + line.text.length, { block: node, line: index, kind: "list", header: inheritedActive, item, cell });
          followingList = inheritedActive;
        }
      }
    }
  };
  visitBlocks(tree.children ?? [], null, null);
  return { tree, references, keywords, lists };
}
