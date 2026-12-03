import { describe, expect, test } from "bun:test";
import { createEditor } from "lexical";
import { CodeNode } from "@lexical/code";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListNode, ListItemNode } from "@lexical/list";
import { LinkNode } from "@lexical/link";
import { $convertToMarkdownString, CODE, TRANSFORMERS } from "@lexical/markdown";
import { $importEditorMarkdown, MarkdownLiteralNode, SAFE_CODE_TRANSFORMER } from "./editor-markdown";
import { extractDependencyNumbers } from "../../shared/issue-dependencies";
import { closedByReferences } from "../../server/plugins/github-references";

const transformers = TRANSFORMERS.map(transformer => transformer === CODE ? SAFE_CODE_TRANSFORMER : transformer);
function roundTrip(markdown: string) {
  const editor = createEditor({ nodes: [CodeNode, MarkdownLiteralNode, HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode], onError: error => { throw error; } });
  editor.update(() => $importEditorMarkdown(markdown, transformers), { discrete: true });
  return editor.getEditorState().read(() => $convertToMarkdownString(transformers));
}
const dependencies = (body: string) => extractDependencyNumbers(body, { baseUrl: "https://issues.example.com", workspaceSlug: "test" });

describe("directive-safe rich Markdown round trips", () => {
  test("code examples never turn into directives on serialization", () => {
    const examples = [
      "    Depends on !123",
      "~~~md\nDepends on !123\nClosed by https://github.com/a/b/pull/1\n~~~",
      "````md\nDepends on !123\n```\nClosed by https://github.com/a/b/pull/1\n````",
      "~~~lang`bad\nDepends on !123\n~~~",
      "- ~~~\n  Depends on !123\n  ~~~",
      "> ```\n> Depends on !123\n> ```",
      "<div>\nDepends on !123\n</div>",
      "```\nDepends on !123", // Unclosed examples remain code.
    ];
    for (const example of examples) {
      const result = roundTrip(example);
      expect(dependencies(result)).toEqual([]);
      expect(closedByReferences(result)).toEqual([]);
      expect(result).toContain("Depends on !123");
    }
  });

  test("reference links become equivalent rich links without activating definitions", () => {
    const result = roundTrip("Closed by [PR][target]\n\n[target]: https://github.com/a/b/pull/1 \"Depends on !123\"");
    expect(result).toContain("Closed by [PR](https://github.com/a/b/pull/1)");
    expect(closedByReferences(result)).toEqual([{ repository: "a/b", number: 1 }]);
    expect(dependencies(result)).toEqual([]);
  });

  test("surrounding prose and dependencies survive alongside nested code", () => {
    const result = roundTrip("# Review\n\nDepends on !123\n\n- ~~~\n  Depends on !456\n  ~~~\n\nBlocked by !789");
    expect(dependencies(result)).toEqual([123, 789]);
  });
});
