import { describe, expect, test } from "bun:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import { bodyAfterLeadingTitle, deriveIssueTitle, prependLegacyTitle, replaceLeadingTitle, titleHeading } from "./issue-content";

// GFM may additionally autolink literal URLs; CommonMark must remain text.
const parser = unified().use(remarkParse);

describe("literal title headings", () => {
  test("ordinary prose punctuation stays readable", () => {
    expect(titleHeading("inspect-work (25P03)")).toBe("# inspect-work (25P03)");
    expect(titleHeading("Fix #123: a.b + c! {ok} | done > next")).toBe("# Fix #123: a.b + c! {ok} | done \\> next");
  });

  for (const title of [
    "inspect-work (25P03)", "*literal* **bold** _em_ ~~strike~~",
    "[link](https://example.com)", "![image](image.png)", "[reference][id]",
    "<script>alert(1)</script>", "<https://example.com>",
    "https://example.com www.example.com user@example.com",
    "`code` and ``more``", "&amp; &#35; &#x41;", "back\\slash \\*literal*",
    "ends in ###", "###", "#123 and #bug", "{} + - . ! > | (parentheses)",
  ]) {
    test(`round trips ${JSON.stringify(title)}`, () => {
      const heading = titleHeading(title);
      expect(deriveIssueTitle(heading)).toBe(title);
      const tree = parser.parse(`${heading}\n\n[id]: https://example.com`);
      const node = tree.children[0];
      expect(node?.type).toBe("heading");
      if (node?.type !== "heading") throw new Error("Expected heading");
      expect(node.children).toEqual([expect.objectContaining({ type: "text", value: title })]);
      expect(prependLegacyTitle(title, `${heading}\n\nBody`)).toBe(`${heading}\n\nBody`);
      expect(replaceLeadingTitle(title, "# Old title\n\nBody")).toBe(`${heading}\n\nBody`);
    });
  }

  test("normalizes title newlines without changing body", () => {
    expect(replaceLeadingTitle("  New\r\ntitle  ", "# Old\n\nBody\n")).toBe("# New title\n\nBody\n");
  });
});

describe("the body after its leading title", () => {
  test("drops a leading ATX or setext heading and the blank lines after it", () => {
    expect(bodyAfterLeadingTitle("# Title\n\nBody\n")).toBe("Body\n");
    expect(bodyAfterLeadingTitle("\n\n## Title ##\nBody")).toBe("Body");
    expect(bodyAfterLeadingTitle("Title\n=====\n\nBody")).toBe("Body");
  });
  test("a body that is only a title has no description", () => {
    expect(bodyAfterLeadingTitle("# Title")).toBe("");
  });
  test("a body that does not open with a heading is kept whole", () => {
    expect(bodyAfterLeadingTitle("First line\n\n# Later heading")).toBeNull();
    expect(bodyAfterLeadingTitle("```\n# not a heading\n```")).toBeNull();
  });
});
