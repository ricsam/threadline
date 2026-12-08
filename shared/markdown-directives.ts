import { githubPullReference, type GitHubPullReference } from "./github-pull-references";
import { gitMcpChangeReference, type GitMcpChangeReference } from "./gitmcp-change-references";
import { isIssueId, issueReference } from "./issue-references";

/** Minimal mdast-compatible shape, also usable by editor adapters. */
export type DirectiveNode = {
  type: string;
  value?: string;
  url?: string;
  identifier?: string;
  depth?: number;
  position?: { start: { line: number; column: number; offset?: number }; end: { line: number; column: number; offset?: number } };
  children?: DirectiveNode[];
};
export type DirectiveKind = "dependency" | "github" | "gitmcp";
export type DirectiveHighlight = { node: DirectiveNode; start: number; end: number; kind: DirectiveKind };

// Unlike whitespace, this cannot join words or make a link label into a directive.
export const directiveBarrier = "\u0000";
export const excludedDirectiveNodes = new Set(["code", "inlineCode", "blockquote", "html", "image", "imageReference", "definition"]);
// Match whole words in prose without joining lines or hyphenated identifiers.
export const dependencyAlias = /(?<![\p{L}\p{N}\p{M}_-])(?:depends[^\S\r\n]+on|dependencies|child-issues|blocked[^\S\r\n]+by|blockers)(?=\s|:|$)[\t ]*:?/iu;

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const phrasingBlocks = new Set(["paragraph", "heading", "tableCell"]);

/** The tags of one `html` node: closing tags, and opening tags that can contain
 * content (not void or self-closed). Comments never contain tags. */
function htmlTags(value: string): { closing: boolean; name: string }[] {
  const tags: { closing: boolean; name: string }[] = [];
  for (const tag of value.replace(/<!--[\s\S]*?(?:-->|$)/g, "").matchAll(/<\s*(\/?)\s*([a-z][a-z0-9-]*)\b[^>]*>/gi)) {
    const name = tag[2]!.toLowerCase();
    if (tag[1]) tags.push({ closing: true, name });
    else if (!voidTags.has(name) && !/\/\s*>$/.test(tag[0])) tags.push({ closing: false, name });
  }
  return tags;
}

function lastIndexByName(tags: { name: string }[], name: string): number {
  for (let index = tags.length - 1; index >= 0; index--) if (tags[index]!.name === name) return index;
  return -1;
}

/** Opening tags written inside prose (a paragraph, heading or table cell) that
 * no later closing tag ends, by `html` node and index among its opening tags.
 * Such a tag is a placeholder such as `<label>` or `<host>`, not a container:
 * it must not hide the rest of its body. Visits `html` nodes in the order and
 * scope the directive scanners track them (never in code, quotes, images,
 * definitions or link labels). */
function unclosedInlineTags(tree: DirectiveNode): Map<DirectiveNode, Set<number>> {
  const open: { node: DirectiveNode; index: number; name: string; inline: boolean }[] = [];
  const visit = (node: DirectiveNode, inline: boolean) => {
    if (node.type === "html") {
      let index = 0;
      for (const tag of htmlTags(node.value ?? "")) {
        if (!tag.closing) { open.push({ node, index: index++, name: tag.name, inline }); continue; }
        const match = lastIndexByName(open, tag.name);
        if (match !== -1) open.splice(match);
      }
      return;
    }
    if (excludedDirectiveNodes.has(node.type) || node.type === "link" || node.type === "linkReference") return;
    for (const child of node.children ?? []) visit(child, inline || phrasingBlocks.has(node.type));
  };
  visit(tree, false);
  const result = new Map<DirectiveNode, Set<number>>();
  for (const entry of open) {
    if (!entry.inline) continue;
    const indexes = result.get(entry.node) ?? new Set<number>();
    indexes.add(entry.index);
    result.set(entry.node, indexes);
  }
  return result;
}

/** An HTML element that hides the prose after it until it closes. */
export type DirectiveHtmlTag = { name: string; line?: number };

/** Shared across blocks because HTML containers can contain blank lines.
 * Pass the whole tree: a tag opened in prose counts as a container only when a
 * later closing tag ends it, so a placeholder such as `<label>` hides nothing.
 * An unclosed HTML block (a tag on a line of its own) still hides the rest. */
export function createDirectiveHtmlState(tree?: DirectiveNode) {
  const placeholders = tree ? unclosedInlineTags(tree) : new Map<DirectiveNode, Set<number>>();
  const tags: DirectiveHtmlTag[] = [];
  return {
    get active() { return tags.length > 0; },
    /** The outermost open element: the one that hides the current prose. */
    get opener(): DirectiveHtmlTag | undefined { return tags[0]; },
    track(node: DirectiveNode) {
      const skip = placeholders.get(node);
      let index = 0;
      for (const tag of htmlTags(node.value ?? "")) {
        if (tag.closing) {
          const match = lastIndexByName(tags, tag.name);
          if (match !== -1) tags.splice(match);
        } else if (!skip?.has(index++)) tags.push({ name: tag.name, line: node.position?.start.line });
      }
    },
  };
}
export type DirectiveHtmlState = ReturnType<typeof createDirectiveHtmlState>;
export type DirectiveSegment = { node: DirectiveNode; start: number; end: number };
type Segment = DirectiveSegment;
/** Prose an open HTML element hides, projected like `value`, with the element hiding each text segment. */
export type HiddenDirectiveText = { value: string; segments: (Segment & { tag: DirectiveHtmlTag })[] };

/** Preserve text-node offsets while replacing non-prose content with barriers.
 * Links contribute only their destination, never their labels; `links` records
 * where each projected link value starts and ends. Prose inside an open HTML
 * element is a barrier in `value` and is projected into `hidden` instead. */
export function projectDirectiveText(node: DirectiveNode, linkValue: (node: DirectiveNode) => string = (link) => link.url ? `<${link.url}>` : directiveBarrier, html = createDirectiveHtmlState(node)): { value: string; segments: Segment[]; links: Segment[]; hidden: HiddenDirectiveText } {
  let value = "";
  const segments: Segment[] = [];
  const links: Segment[] = [];
  const hidden: HiddenDirectiveText = { value: "", segments: [] };
  const visit = (current: DirectiveNode) => {
    if (current.type === "html") { html.track(current); value += directiveBarrier; hidden.value += directiveBarrier; return; }
    if (excludedDirectiveNodes.has(current.type)) { value += directiveBarrier; hidden.value += directiveBarrier; return; }
    if (current.children && !["link", "linkReference"].includes(current.type)) {
      for (const child of current.children) visit(child);
      return;
    }
    const tag = html.opener;
    if (tag) {
      value += directiveBarrier;
      if (current.type === "link" || current.type === "linkReference") hidden.value += linkValue(current);
      else if (current.type === "break") hidden.value += "\n";
      else if (current.type === "text") {
        const start = hidden.value.length;
        hidden.value += current.value ?? "";
        hidden.segments.push({ node: current, start, end: hidden.value.length, tag });
      } else hidden.value += directiveBarrier;
      return;
    }
    hidden.value += current.type === "break" ? "\n" : directiveBarrier;
    if (current.type === "link" || current.type === "linkReference") {
      const start = value.length;
      value += linkValue(current);
      links.push({ node: current, start, end: value.length });
      return;
    }
    if (current.type === "break") { value += "\n"; return; }
    if (current.type === "text") {
      const start = value.length;
      value += current.value ?? "";
      segments.push({ node: current, start, end: value.length });
      return;
    }
    for (const child of current.children ?? []) visit(child);
  };
  visit(node);
  return { value, segments, links, hidden };
}

export function findGithubDirectiveReferences(value: string): { start: number; end: number; reference: GitHubPullReference }[] {
  const matches: { start: number; end: number; reference: GitHubPullReference }[] = [];
  for (const match of value.matchAll(/\b(closed\s+by)\s+<?(https:\/\/github\.com\/[^\s<>\u0000`"'\[\]]+)/gi)) {
    const reference = githubPullReference(match[2]!.replace(/[.,;:!?)\}*~]+$/, ""));
    if (reference) matches.push({ start: match.index!, end: match.index! + match[1]!.length, reference });
  }
  return matches;
}

/** `Closed by` and the web page of a git-mcp merge or pull request (…/merge-requests/12 or
 * …/pulls/12) on any http(s) host: which host is a git-mcp server is the plugin's setting. */
export function findGitMcpDirectiveReferences(value: string): { start: number; end: number; reference: GitMcpChangeReference }[] {
  const matches: { start: number; end: number; reference: GitMcpChangeReference }[] = [];
  for (const match of value.matchAll(/\b(closed\s+by)\s+<?(https?:\/\/[^\s<>\u0000`"'\[\]]+)/gi)) {
    const reference = gitMcpChangeReference(match[2]!.replace(/[.,;:!?)\}*~]+$/, ""));
    if (reference) matches.push({ start: match.index!, end: match.index! + match[1]!.length, reference });
  }
  return matches;
}

/** Run per prose block: block boundaries cannot join keywords and references. */
export function visitDirectiveBlocks(tree: DirectiveNode, visit: (node: DirectiveNode, html: DirectiveHtmlState) => void, html = createDirectiveHtmlState(tree)): void {
  if (tree.type === "html") { html.track(tree); return; }
  if (excludedDirectiveNodes.has(tree.type)) return;
  if (phrasingBlocks.has(tree.type)) { visit(tree, html); return; }
  for (const node of tree.children ?? []) visitDirectiveBlocks(node, visit, html);
}

/** Definitions supply link destinations, but their contents never activate keywords.
 * CommonMark uses the first definition, with case-insensitive normalized labels. */
export function directiveLinkResolver(tree: DirectiveNode): (node: DirectiveNode) => string {
  const definitions = new Map<string, string>();
  const normalize = (label: string) => label.trim().replace(/\s+/g, " ").toUpperCase();
  const visit = (node: DirectiveNode) => {
    if (node.type === "definition" && node.identifier && node.url) {
      const key = normalize(node.identifier);
      if (!definitions.has(key)) definitions.set(key, node.url);
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return (node) => {
    const url = node.url ?? definitions.get(normalize(node.identifier ?? ""));
    return url ? `<${url}>` : directiveBarrier;
  };
}

/** A list must start with a real reference, not arbitrary prose containing one.
 * One entry is enough; comma- and `and`-separated tails may follow, as may prose.
 * URL validation is syntactic here: highlighting never promises access/existence. */
function startsWithDependencyReference(value: string): boolean {
  const text = value.trimStart();
  const number = /^!([1-9]\d*)(?![\p{L}\p{N}\p{M}_-]|\.\d)/u.exec(text);
  if (number) return isIssueId(number[1]!);
  const link = /^(?:<(https?:\/\/[^\s<>\u0000]+)>|(https?:\/\/[^\s<>\u0000]+))/i.exec(text);
  if (!link) return false;
  try {
    // Projected Markdown destinations are atomic; only bare prose URLs may
    // have sentence punctuation outside the actual reference.
    const url = new URL(link[1] ?? link[2]!.replace(/[.,;:!?)\}]+$/, ""));
    return !url.username && !url.password && !!issueReference(url.pathname);
  } catch { return false; }
}

export function findDirectiveHighlights(tree: DirectiveNode): DirectiveHighlight[] {
  const matches = new Map<DirectiveNode, Set<DirectiveHighlight>>();
  const resolveLink = directiveLinkResolver(tree);
  const html = createDirectiveHtmlState(tree);
  const add = (spans: DirectiveHighlight[]) => {
    for (const span of spans) {
      const nodeMatches = matches.get(span.node) ?? new Set<DirectiveHighlight>();
      nodeMatches.add(span);
      matches.set(span.node, nodeMatches);
    }
  };
  // Carry a potential header only into its following Markdown list, never into
  // unrelated prose, table cells, code, quotes or HTML. Reuse its span objects so
  // multiple valid list entries still highlight the header just once.
  const visit = (nodes: DirectiveNode[], inherited: DirectiveHighlight[] = []) => {
    let followingList = inherited;
    let active = inherited;
    for (const node of nodes) {
      if (node.type === "html") html.track(node);
      if (excludedDirectiveNodes.has(node.type)) { followingList = []; active = []; continue; }
      if (node.type === "list") {
        for (const item of node.children ?? []) visit(item.children ?? [], html.active ? [] : followingList);
        continue;
      }
      if (!["paragraph", "heading", "tableCell"].includes(node.type)) {
        visit(node.children ?? []);
        followingList = [];
        active = [];
        continue;
      }
      if (node.type === "heading") active = [];
      const { value, segments } = projectDirectiveText(node, resolveLink, html);
      const spans = (start: number, end: number, kind: DirectiveKind): DirectiveHighlight[] => segments.flatMap(segment => {
        const from = Math.max(start, segment.start), to = Math.min(end, segment.end);
        return from < to ? [{ node: segment.node, start: from - segment.start, end: to - segment.start, kind }] : [];
      });
      followingList = [];
      let offset = 0;
      for (const line of value.split("\n")) {
        if (node.type !== "heading" && startsWithDependencyReference(line)) add(active);
        followingList = node.type === "heading" ? [] : active;
        for (const alias of line.matchAll(new RegExp(dependencyAlias.source, "giu"))) {
          const start = offset + alias.index!;
          const keyword = spans(start, start + alias[0].trimEnd().length, "dependency");
          const tail = line.slice(alias.index! + alias[0].length);
          if (startsWithDependencyReference(tail)) add(keyword);
          // Empty labels are provisional until a following list supplies a reference.
          followingList = tail.trim() === "" ? keyword : [];
        }
        offset += line.length + 1;
      }
      for (const match of findGithubDirectiveReferences(value)) add(spans(match.start, match.end, "github"));
      for (const match of findGitMcpDirectiveReferences(value)) add(spans(match.start, match.end, "gitmcp"));
    }
  };
  visit([tree]);
  const result: DirectiveHighlight[] = [];
  const ordered = (node: DirectiveNode) => {
    result.push(...[...(matches.get(node) ?? [])].sort((a, b) => a.start - b.start));
    for (const child of node.children ?? []) ordered(child);
  };
  ordered(tree);
  return result;
}

/** Directive-like prose that an open HTML element hides, so it has no effect. */
export type IgnoredDirective = {
  kind: DirectiveKind;
  /** The directive's text from its keyword to the end of its line, shortened. */
  text: string;
  /** The keyword's 1-based source line, when the tree has positions. */
  line?: number;
  /** The open element that hides it. */
  tag: DirectiveHtmlTag;
  /** The keyword's spans, for marking it in an editor. */
  highlights: DirectiveHighlight[];
};

/** What would be a dependency or closing directive if it weren't inside an open
 * HTML element, in document order. Code spans, code blocks, quotes and comments
 * are deliberate examples and are not reported. */
export function findIgnoredDirectives(tree: DirectiveNode): IgnoredDirective[] {
  const resolveLink = directiveLinkResolver(tree);
  const result: IgnoredDirective[] = [];
  visitDirectiveBlocks(tree, (block, html) => {
    const { hidden } = projectDirectiveText(block, resolveLink, html);
    if (!hidden.segments.length) return;
    const found: IgnoredDirective[] = [];
    const add = (kind: DirectiveKind, start: number, keywordEnd: number, lineEnd: number) => {
      const parts = hidden.segments.flatMap(segment => {
        const from = Math.max(start, segment.start), to = Math.min(keywordEnd, segment.end);
        return from < to ? [{ segment, highlight: { node: segment.node, start: from - segment.start, end: to - segment.start, kind } }] : [];
      });
      const first = parts[0];
      if (!first) return;
      const text = hidden.value.slice(start, lineEnd).replace(/<(https?:\/\/[^\s<>]+)>/gi, "$1").replaceAll(directiveBarrier, " ").replace(/\s+/g, " ").trim();
      const node = first.segment.node, sourceLine = node.position?.start.line;
      found.push({
        kind,
        text: text.length > 120 ? `${text.slice(0, 119)}…` : text,
        ...(sourceLine === undefined ? {} : { line: sourceLine + ((node.value ?? "").slice(0, first.highlight.start).match(/\n/g)?.length ?? 0) }),
        tag: first.segment.tag,
        highlights: parts.map(part => part.highlight),
      });
    };
    let offset = 0;
    for (const line of hidden.value.split("\n")) {
      for (const alias of line.matchAll(new RegExp(dependencyAlias.source, "giu"))) {
        if (!startsWithDependencyReference(line.slice(alias.index! + alias[0].length))) continue;
        const start = offset + alias.index!;
        add("dependency", start, start + alias[0].trimEnd().length, offset + line.length);
      }
      offset += line.length + 1;
    }
    for (const match of findGithubDirectiveReferences(hidden.value)) {
      const lineEnd = hidden.value.indexOf("\n", match.start);
      add("github", match.start, match.end, lineEnd === -1 ? hidden.value.length : lineEnd);
    }
    for (const match of findGitMcpDirectiveReferences(hidden.value)) {
      const lineEnd = hidden.value.indexOf("\n", match.start);
      add("gitmcp", match.start, match.end, lineEnd === -1 ? hidden.value.length : lineEnd);
    }
    result.push(...found.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)));
  });
  return result;
}

/** How an ignored directive reads in write receipts and editor titles. */
export function ignoredDirectiveReason(ignored: Pick<IgnoredDirective, "tag">): string {
  const { name, line } = ignored.tag;
  return `Ignored: inside the HTML element <${name}>${line === undefined ? "" : ` opened on line ${line}`}, which hides the prose after it until </${name}>. If <${name}> is a placeholder, write it in a code span.`;
}
