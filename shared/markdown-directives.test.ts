import { describe, expect, test } from "bun:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { findDirectiveHighlights, type DirectiveNode } from "./markdown-directives";
import { closedByReferences } from "../server/plugins/github-references";
import { extractDependencyNumbers } from "./issue-dependencies";

const parser = unified().use(remarkParse).use(remarkGfm);
const highlights = (body: string) => findDirectiveHighlights(parser.parse(body));
const highlightedText = (body: string) => highlights(body).map(({ node, start, end }) => node.value!.slice(start, end)).join("");
const pr = "https://github.com/Owner/Repo/pull/123";
const deps = (body: string) => extractDependencyNumbers(body, { baseUrl: "https://issues.example.com", workspaceSlug: "test" });

describe("shared Markdown directives", () => {
  test("highlights aliases, optional colon, headings, soft lines and populated list headers", () => {
    for (const alias of ["Depends on", "dependencies", "Child-Issues", "BLOCKED BY", "Blockers"])
      for (const prefix of ["", "### ", "- "])
        expect(highlightedText(`${prefix}${alias}: !123`)).toBe(`${alias}:`);
    expect(highlightedText("Depends on:\n - !123\n\nBlockers\n - !124")).toBe("Depends on:Blockers");
    expect(highlightedText("Other text\nDependencies: !123")).toBe("Dependencies:");
    expect(highlightedText("This depends on !123")).toBe("depends on");
  });

  test("does not highlight bare aliases, ordinary prose, or malformed issue lists", () => {
    for (const alias of ["Depends on", "dependencies", "Child-Issues", "BLOCKED BY", "Blockers"]) {
      for (const tail of ["", ":", " the weather", " the weather, see !123", " !0", " !01", " !123abc", " !123-abc", " !12.5", " !9007199254740992", " `!123`", " [!123](https://example.com)", " ![!123](image.png)", " <span>!123</span>"]) {
        expect(highlights(`${alias}${tail}`)).toEqual([]);
      }
    }
    for (const body of [
      "Depends on:\n- prose only", "Depends on:\n- !0\n- `!123`", "Depends on:\n\n!123",
      "Depends on:\nRelated\n- !123", "Depends on:\n\n## Other\n- !123",
      "Depends on:\n\n> - !123", "Depends on:\n\n```\n- !123\n```",
      "Depends on:\n\n<div>\n\n- !123\n\n</div>", "Depends on:\n\n---\n\n- !123",
      "Depends on:\n\n[ref]: https://example.com\n\n- !123", "Depends on:\n\n| !123 |\n| --- |",
      "Depends on:\n- prose\n\n  ## Other\n\n  !123",
      "| Depends on | !123 |\n| --- | --- |", "Depends on the weather\n- !123",
      "Depends on\n!123", "Depends on !\n123", "Depends on !`ignored`123",
    ]) expect(highlights(body)).toEqual([]);
  });

  test("supports comma, and, and mixed issue lists with canonical numbers and URLs", () => {
    const url = "https://issues.example.com/w/test/issues/124";
    for (const references of ["!123 and !124", "!123 AND !124", "!123, !124 and !125", "!123, !124, and !125", `!123 and ${url}`, `[review](${url}) and !123`, `<${url}> and !123`, `[review][target] and !123\n\n[target]: ${url}`]) {
      for (const alias of ["Depends on", "Dependencies", "Child-Issues", "Blocked by", "Blockers"]) {
        expect(highlightedText(`${alias}: ${references}`)).toBe(`${alias}:`);
        expect(deps(`${alias}: ${references}`)).toEqual(references.includes("!125") ? [123, 124, 125] : [123, 124]);
      }
    }
    for (const suffix of ["!", ".", ")", "/extra"]) {
      expect(highlights(`Depends on [bad](<${url}${suffix}>)`)).toEqual([]);
      expect(highlights(`Depends on <${url}${suffix}>`)).toEqual([]);
    }
    expect(highlightedText(`Depends on ${url}.`)).toBe("Depends on");
    expect(highlightedText("Depends on the weather, but blocked by !123 and !124")).toBe("blocked by");
    expect(highlightedText("Depends on !123 and is blocked by !124; dependencies !125.")).toBe("Depends onblocked bydependencies");
  });

  test("list headers highlight only once a reference exists in their own following list", () => {
    for (const body of [
      "Depends on:\n- !123 and !124", "# Depends on\n1. !123\n2. !124", "**Depends on:**\n- !123\n- !124",
      "Depends on:\n- prose\n- !123", "Depends on:\n- parent\n  - !123", "- Depends on:\n  - !123",
      "Depends on:\n- `!999`\n- !123", "Depends on:\n- <span>!999</span>\n- !123",
      "Depends on:\n- !123\n+ !124\n* !125",
    ]) expect(highlightedText(body)).toMatch(/^Depends on:?$/);
    expect(highlightedText("Depends on:\n\n- Blockers !123\n\nDependencies:\n- !124")).toBe("BlockersDependencies:");
    expect(highlightedText(`Depends on:\n- !123\n\nClosed by ${pr}`)).toBe("Depends on:Closed by");
  });

  test("retains text-node identity and UTF-16 offsets across emphasis", () => {
    const a: DirectiveNode = { type: "text", value: "Dep" };
    const b: DirectiveNode = { type: "text", value: "ends on:" };
    const tree: DirectiveNode = { type: "paragraph", children: [a, { type: "strong", children: [b] }, { type: "text", value: " !123" }] };
    const result = findDirectiveHighlights(tree);
    expect(result).toEqual([{ node: a, start: 0, end: 3, kind: "dependency" }, { node: b, start: 0, end: 8, kind: "dependency" }]);
    expect(result[0]!.node).toBe(a);
    expect(highlights(`😀 Closed by ${pr}`)[0]!.start).toBe(3);
    expect(highlightedText(`clo**sed** by ${pr}`)).toBe("closed by");
  });

  test("never activates within excluded content or stitches across it", () => {
    for (const body of [
      `\`Depends on !123\``, `> Depends on !123`, "```md\nDepends on !123\n```",
      "<div>Depends on !123</div>", "![Depends on !123](image.png)", "[Depends on !123](https://example.com)",
      "[example]: https://example.com \"Depends on !123\"",
      "Depends `ignored` on !123", "Depends ![ignored](image.png) on !123", "Depends <span></span> on !123",
    ]) {
      expect(highlights(body)).toEqual([]);
      expect(deps(body)).toEqual([]);
    }
    for (const body of [
      `\`closed by ${pr}\``, `> closed by ${pr}`, `\`\`\`\nclosed by ${pr}\n\`\`\``,
      `<div>closed by ${pr}</div>`, `![closed by ${pr}](image.png)`, `[closed by ${pr}](https://example.com)`,
      `closed \`ignored\` by ${pr}`, `closed by \`ignored\` ${pr}`, `closed by ![ignored](image.png) ${pr}`,
      `closed by <span></span> ${pr}`, `closed\n\nby ${pr}`, `closed by\n\n${pr}`,
    ]) {
      expect(highlights(body)).toEqual([]);
      expect(closedByReferences(body)).toEqual([]);
    }
  });

  test("resolves reference-style links without scanning their labels or definitions", () => {
    for (const label of ["[PR][target]", "[TARGET][]", "[target]"]) {
      const body = `Closed by ${label}\n\n[target]: ${pr}`;
      expect(highlightedText(body)).toBe("Closed by");
      expect(closedByReferences(body)).toEqual([{ repository: "owner/repo", number: 123 }]);
    }
    expect(closedByReferences(`[closed by ${pr}][target]\n\n[target]: ${pr}`)).toEqual([]);
    expect(closedByReferences(`[target]: ${pr} "closed by ${pr}"`)).toEqual([]);
    expect(closedByReferences(`Closed by [target]\n\n[target]: https://example.com\n[target]: ${pr}`)).toEqual([]);
  });

  test("dependency keywords stay on a single line even in setext headings", () => {
    for (const body of ["Depends\non !123", "Depends\non !123\n===", "Blocked\nby !123\n---"]) {
      expect(highlights(body)).toEqual([]);
      expect(deps(body)).toEqual([]);
    }
    expect(highlightedText(`Closed by ${pr}\nDependencies: !123`)).toBe("Closed byDependencies:");
  });

  test("literal escaped HTML stays prose, and excluded nodes cannot join a URL", () => {
    const literal = `\\<span>Closed by ${pr} \\</span>`;
    expect(highlightedText(literal)).toBe("Closed by");
    expect(closedByReferences(literal)).toEqual([{ repository: "owner/repo", number: 123 }]);
    for (const body of [
      "Closed by https://github.com/Owner/Repo/pull/`ignored`123",
      "Closed by https://github.com/Owner/Repo/pull/<span></span>123",
      "Closed by https://github.com/Owner/Repo/pull/![ignored](image.png)123",
    ]) {
      expect(highlights(body)).toEqual([]);
      expect(closedByReferences(body)).toEqual([]);
    }
  });

  test("GitHub in-prose directives share canonical validation with backend", () => {
    for (const url of [pr, `<${pr}>`, `[the PR](${pr})`]) {
      const body = `This is CLOSED BY ${url} once merged.`;
      expect(highlightedText(body)).toBe("CLOSED BY");
      expect(closedByReferences(body)).toEqual([{ repository: "owner/repo", number: 123 }]);
    }
    for (const url of ["https://github.com.evil/Owner/Repo/pull/123", "http://github.com/a/b/pull/1", `${pr}?x=1`, `${pr}#x`, `${pr}/files`, "https://github.com/a/b/pull/0", "https://github.com/a/b/pull/9007199254740992"]) {
      expect(highlights(`Closed by ${url}`)).toEqual([]);
      expect(closedByReferences(`Closed by ${url}`)).toEqual([]);
    }
    expect(closedByReferences(`Closed by ${pr}.\n\nCLOSED BY ${pr}`)).toEqual([{ repository: "owner/repo", number: 123 }]);
    // Destinations are atomic: surrounding prose must not complete a partial URL.
    expect(closedByReferences("Closed by [PR](https://github.com/Owner/Repo/pull/)123")).toEqual([]);
    expect(highlights("[ignored](Dependencies:) !123")).toEqual([]);
  });
});
