import { useEffect } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $isCodeNode } from "@lexical/code";
import { $isLinkNode } from "@lexical/link";
import { $isHeadingNode, $isQuoteNode } from "@lexical/rich-text";
import {
  $applyNodeReplacement, $createTextNode, $getRoot, $isElementNode, $isLineBreakNode, $isTextNode,
  RootNode, TextNode, type EditorConfig, type LexicalNode, type NodeKey, type SerializedTextNode,
} from "lexical";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { excludedDirectiveNodes, findDirectiveHighlights, type DirectiveHighlight, type DirectiveKind, type DirectiveNode } from "../../shared/markdown-directives";
import { directiveTitle } from "./directive-markdown";
import { MarkdownLiteralNode } from "./editor-markdown";

const parser = unified().use(remarkParse).use(remarkGfm);

/** A literal source block shows raw Markdown and is never prose, but an HTML
 * element it opens hides the prose after it, as on the server. Keep only its
 * HTML, where it stands, and make everything else opaque. */
function literalHtml(node: DirectiveNode): DirectiveNode {
  if (node.type === "html") return { type: "html", value: node.value };
  if (excludedDirectiveNodes.has(node.type)) return { type: node.type };
  if (!node.children || node.type === "link" || node.type === "linkReference") return { type: "image" };
  return { type: node.type, children: node.children.map(literalHtml) };
}

/** Editable text, not an atomic token. The Markdown exporter sees ordinary text. */
export class DirectiveTextNode extends TextNode {
  __kind: DirectiveKind;
  constructor(text = "", kind: DirectiveKind = "dependency", key?: NodeKey) {
    super(text, key);
    this.__kind = kind;
  }
  static getType() { return "issue-directive"; }
  static clone(node: DirectiveTextNode) { return new DirectiveTextNode(node.__text, node.__kind, node.__key); }
  static importJSON(node: SerializedTextNode & { kind?: DirectiveKind }) {
    return $applyNodeReplacement(new DirectiveTextNode("", node.kind)).updateFromJSON(node);
  }
  exportJSON() { return { ...super.exportJSON(), kind: this.__kind }; }
  createDOM(config: EditorConfig) {
    const element = super.createDOM(config);
    element.classList.add("directive-keyword");
    element.title = directiveTitle(this.__kind);
    return element;
  }
}

function $plain(node: TextNode) {
  return $createTextNode(node.getTextContent()).setFormat(node.getFormat()).setStyle(node.getStyle()).setDetail(node.getDetail());
}

/** Root transform rechecks context when *another* node changes (a PR URL, code
 * format, quote/list ancestry, etc.). Splits/replacements retain the selection;
 * styling adds no Markdown syntax and no separate undo entry. */
function $highlightDirectives() {
  const textNodes = new Map<DirectiveNode, TextNode>();
  const convert = (node: LexicalNode): DirectiveNode => {
    if (node instanceof MarkdownLiteralNode) return { type: "literal", children: ((parser.parse(node.getTextContent()) as DirectiveNode).children ?? []).map(literalHtml) };
    if ($isCodeNode(node)) return { type: "code" };
    if ($isQuoteNode(node)) return { type: "blockquote" };
    if ($isTextNode(node)) {
      const text = { type: node.hasFormat("code") ? "inlineCode" : "text", value: node.getTextContent() };
      textNodes.set(text, node);
      return text;
    }
    if ($isLineBreakNode(node)) return { type: "break" };
    if ($isLinkNode(node)) return { type: "link", url: node.getURL() };
    if (!$isElementNode(node)) return { type: "image" }; // Opaque decorators are never prose.
    const type = $isHeadingNode(node) ? "heading" : node.getType() === "listitem" ? "listItem" : node.getType();
    let children = node.getChildren().map(convert);
    // Lexical list items hold inline text directly; Markdown wraps it in a paragraph.
    if (type === "listItem") {
      const blocks: DirectiveNode[] = [];
      let inline: DirectiveNode[] = [];
      const flush = () => { if (inline.length) blocks.push({ type: "paragraph", children: inline }); inline = []; };
      for (const child of children) {
        if (["list", "paragraph", "heading", "code", "blockquote"].includes(child.type)) { flush(); blocks.push(child); }
        else inline.push(child);
      }
      flush();
      children = blocks;
    }
    return { type, children };
  };
  const matches = new Map<TextNode, DirectiveHighlight[]>();
  for (const match of findDirectiveHighlights(convert($getRoot()))) {
    const node = textNodes.get(match.node)!;
    const list = matches.get(node) ?? [];
    list.push(match);
    matches.set(node, list);
  }
  for (const node of $getRoot().getAllTextNodes()) {
    const spans = (matches.get(node) ?? []).sort((a, b) => a.start - b.start);
    if (!spans.length) {
      if (node instanceof DirectiveTextNode) node.replace($plain(node));
      continue;
    }
    if (!(node.isSimpleText() || node instanceof DirectiveTextNode) || node.getMode() !== "normal") continue;
    const length = node.getTextContentSize();
    if (node instanceof DirectiveTextNode && spans.length === 1 && spans[0]!.start === 0 && spans[0]!.end === length && spans[0]!.kind === node.__kind) continue;
    const boundaries = [...new Set(spans.flatMap(span => [span.start, span.end]))].filter(offset => offset > 0 && offset < length).sort((a, b) => a - b);
    let offset = 0;
    for (const segment of node.splitText(...boundaries)) {
      const end = offset + segment.getTextContentSize();
      const span = spans.find(span => span.start <= offset && span.end >= end);
      if (span) {
        segment.replace($applyNodeReplacement(new DirectiveTextNode(segment.getTextContent(), span.kind))
          .setFormat(segment.getFormat()).setStyle(segment.getStyle()).setDetail(segment.getDetail()));
      } else if (segment instanceof DirectiveTextNode) segment.replace($plain(segment));
      offset = end;
    }
  }
}

export function DirectivePlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => editor.registerNodeTransform(RootNode, $highlightDirectives), [editor]);
  return null;
}
