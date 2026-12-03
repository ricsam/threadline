import { $convertFromMarkdownString, CODE, type MultilineElementTransformer, type Transformer } from "@lexical/markdown";
import { $createCodeNode, $isCodeNode, CodeNode, type SerializedCodeNode } from "@lexical/code";
import { $applyNodeReplacement, $createTextNode, type NodeKey } from "lexical";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Nodes } from "mdast";

const parser = unified().use(remarkParse).use(remarkGfm);

/** Unsupported block structures remain editable as source, never as active prose. */
export class MarkdownLiteralNode extends CodeNode {
  constructor(key?: NodeKey) { super(undefined, key); }
  static getType() { return "markdown-literal"; }
  static clone(node: MarkdownLiteralNode) { return new MarkdownLiteralNode(node.__key); }
  static importJSON(node: SerializedCodeNode) {
    return $applyNodeReplacement(new MarkdownLiteralNode()).updateFromJSON(node);
  }
}

/** Longer fences keep embedded backticks from exposing code as live directives
 * after any rich-text edit causes Markdown serialization. */
export const SAFE_CODE_TRANSFORMER: MultilineElementTransformer = {
  ...CODE,
  dependencies: [CodeNode, MarkdownLiteralNode],
  export: node => {
    if (node instanceof MarkdownLiteralNode) return node.getTextContent();
    if (!$isCodeNode(node)) return null;
    const text = node.getTextContent();
    const language = node.getLanguage() || "";
    const marker = language.includes("`") ? "~" : "`";
    let length = 3;
    for (const match of text.matchAll(marker === "`" ? /`+/g : /~+/g)) length = Math.max(length, match[0].length + 1);
    const fence = marker.repeat(length);
    return `${fence}${language}\n${text}\n${fence}`;
  },
};

/** Lexical's built-in importer understands only triple-backtick fences. Use the
 * same CommonMark parser as preview for top-level code/HTML blocks before its
 * inline transforms can interpret examples as editable directive prose. */
export function $importEditorMarkdown(markdown: string, transformers: Transformer[]) {
  let tree = parser.parse(markdown);
  // Lexical has no reference-link transformer. Expand only resolved reference
  // nodes (never code/HTML) to equivalent inline links for its rich view.
  const definitions = new Map<string, string>();
  const collectDefinitions = (node: Nodes) => {
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if ("children" in node) node.children.forEach(collectDefinitions);
  };
  collectDefinitions(tree);
  const replacements: { start: number; end: number; text: string }[] = [];
  const expandReferences = (node: Nodes) => {
    if (node.type === "linkReference") {
      const url = definitions.get(node.identifier);
      const first = node.children[0], last = node.children.at(-1);
      if (url && first && last) {
        const label = markdown.slice(first.position!.start.offset, last.position!.end.offset);
        replacements.push({ start: node.position!.start.offset!, end: node.position!.end.offset!, text: `[${label}](${url.replace(/\(/g, "%28").replace(/\)/g, "%29")})` });
      }
      return;
    }
    if ("children" in node) node.children.forEach(expandReferences);
  };
  expandReferences(tree);
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
    markdown = markdown.slice(0, replacement.start) + replacement.text + markdown.slice(replacement.end);
  }
  if (replacements.length) tree = parser.parse(markdown);
  // Lexical cannot faithfully import code nested in a list/quote. Keep those
  // containers as editable Markdown source rather than silently activating an
  // example when another part of the document is saved.
  const containsLiteral = (node: Nodes): boolean => node.type === "code" || node.type === "html"
    || node.type === "definition" || ("children" in node && node.children.some(containsLiteral));
  const blocks = new Map(tree.children.filter(containsLiteral)
    .map(node => [node.position!.start.line - 1, node]));
  const blockImporter: MultilineElementTransformer = {
    type: "multiline-element",
    dependencies: [CodeNode, MarkdownLiteralNode],
    regExpStart: /^/,
    replace: () => false,
    handleImportAfterStartMatch: ({ rootNode, startLineIndex }) => {
      const block = blocks.get(startLineIndex);
      if (!block) return null;
      const node = block.type === "code" ? $createCodeNode(block.lang ?? undefined)
        : $applyNodeReplacement(new MarkdownLiteralNode());
      const value = block.type === "code" ? block.value
        : markdown.slice(block.position!.start.offset, block.position!.end.offset);
      node.append($createTextNode(value));
      rootNode.append(node);
      return [true, block.position!.end.line - 1];
    },
  };
  $convertFromMarkdownString(markdown, [blockImporter, ...transformers]);
}
