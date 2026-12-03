import { expect, test } from "bun:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { findDirectiveHighlights, findIgnoredDirectives, ignoredDirectiveReason } from "./markdown-directives";
import { extractDependencyNumbers } from "./issue-dependencies";
import { closedByReferences } from "../server/plugins/github-references";

const parser = unified().use(remarkParse).use(remarkGfm);
const marks = (body: string) => findDirectiveHighlights(parser.parse(body)).map(({ node, start, end }) => node.value!.slice(start, end)).join("");
const deps = (body: string) => extractDependencyNumbers(body, { baseUrl: "https://issues.example", workspaceSlug: "team" });
const pr = "https://github.com/owner/repo/pull/123";

test.each(["depends on", "Dependencies", "CHILD-ISSUES", "Blocked by", "blockers"])("prose %s has matching parser/highlighter boundaries", (alias) => {
  for (const colon of ["", ":"]) {
    for (const body of [`Some !99 context ${alias}${colon} !123, !124.`, `# Some !99 context ${alias}${colon} !123, !124.`, `- Context **${alias}${colon}** !123, !124.`]) {
      expect(deps(body)).toEqual([123, 124]);
      expect(marks(body)).toBe(alias + colon);
    }
    expect(deps(`Context (${alias}${colon} !123).`)).toEqual([123]);
    expect(deps(`Context ${alias}${colon}\n- !123\n- !124`)).toEqual([123, 124]);
  }
  for (const prefix of ["not", "é", "字", "1", "_", "pre-", "a\u0301"])
    for (const body of [`Context ${prefix}${alias} !123`, `Context **${prefix}${alias}** !123`]) {
      expect(deps(body)).toEqual([]);
      expect(marks(body)).toBe("");
    }
  for (const suffix of ["x", "é", "-extra", "_extra", "1"]) {
    expect(deps(`Context ${alias}${suffix} !123`)).toEqual([]);
    expect(marks(`Context ${alias}${suffix} !123`)).toBe("");
  }
});

test("prose directives cannot join lines, blocks or table cells", () => {
  for (const body of ["Context depends\non !123", "Context depends\non !123\n===", "Context depends\n\non !123", "| Context depends | on !123 |\n| --- | --- |"] ) {
    expect(deps(body)).toEqual([]);
    expect(marks(body)).toBe("");
  }
  for (const body of ["Context depends on !123\nRelated !124\n\n- !125", "Context depends on !123\nRelated !124\n===", "| Context depends on !123 | Related !124 |\n| --- | --- |"])
    expect(deps(body)).toEqual([123]);
  expect(deps("| Context depends on | !123 |\n| --- | --- |\n| unrelated | !124 |\n\n- !125")).toEqual([]);
});

test.each([
  "<div>DIRECTIVE</div>", "<div>\n\nDIRECTIVE\n\n</div>",
  "<span>DIRECTIVE</span>", "Text <span>\n\nDIRECTIVE\n\n</span>",
  "Text <span>**DIRECTIVE**</span>", "<div>\n\n## DIRECTIVE\n\n</div>",
  "<div>\n\n- DIRECTIVE\n\n</div>", "<div>\n\n| DIRECTIVE | other |\n| --- | --- |\n\n</div>",
  "<div>\n\n<span>DIRECTIVE</span>\n\n</div>", "<!-- DIRECTIVE -->",
])("HTML suppresses parsing and highlighting consistently: %s", (template) => {
  for (const directive of ["Context Child-Issues: !123", `Closed by ${pr}`]) {
    const body = template.replace("DIRECTIVE", directive);
    expect(marks(body)).toBe("");
    expect(deps(body)).toEqual([]);
    expect(closedByReferences(body)).toEqual([]);
    const resumed = `${body}\n\nContext **Child-Issues:** !124\n\nClosed by ${pr}`;
    expect(deps(resumed)).toEqual([124]);
    expect(closedByReferences(resumed)).toEqual([{ repository: "owner/repo", number: 123 }]);
    expect(marks(resumed)).toBe("Child-Issues:Closed by");
  }
});

test("HTML comments and void tags do not leak suppression into following prose", () => {
  for (const prefix of ["<!-- <span> -->", "<hr>", "<br>", "<img src='x'>", "<custom />"]) {
    const body = `${prefix}\n\nContext Child-Issues: !123\n\nClosed by ${pr}`;
    expect(deps(body)).toEqual([123]);
    expect(marks(body)).toBe("Child-Issues:Closed by");
    expect(closedByReferences(body)).toHaveLength(1);
  }
});

test("a tag-like placeholder in prose that never closes hides no later directive", () => {
  const directives = `Closed by ${pr}\n\nDepends on !409`;
  for (const before of [
    `- **Browser:** when a macOS worker is connected, "On <label>" shows only the install and more.`,
    "Point it at a bare <host> first.", "Point it at a `<host>` first.", "Point it at <host>here</host> first.",
    "A void tag <br> here.", "A self-closed <host/> here.", "```\n<host>\n```",
  ]) {
    const body = `${before}\n\n${directives}`;
    expect(closedByReferences(body)).toEqual([{ repository: "owner/repo", number: 123 }]);
    expect(deps(body)).toEqual([409]);
    expect(marks(body)).toBe("Closed byDepends on");
    expect(findIgnoredDirectives(parser.parse(body))).toEqual([]);
  }
  expect(deps("Use <id> here.\n\nDepends on:\n- !409\n- !410")).toEqual([409, 410]);
  expect(marks("Use <id> here.\n\nDepends on:\n- !409\n- !410")).toBe("Depends on:");
  // The same paragraph counts too: the placeholder is not a container.
  expect(deps("Use <id> here, depends on !409")).toEqual([409]);
  // A later tag of the same name doesn't close an earlier placeholder.
  expect(deps("Use <label> here.\n\n<label>Name</label>\n\nDepends on !409")).toEqual([409]);
});

test("HTML containers still hide directives, and the hidden ones are reported", () => {
  const ignored = (body: string) => findIgnoredDirectives(parser.parse(body)).map(({ kind, text, line, tag }) => ({ kind, text, line, tag }));
  // An unclosed tag on a line of its own is an HTML block: it hides the rest.
  const block = `Intro\n\n<details>\n\nContext Child-Issues: !123\n\nClosed by ${pr}`;
  expect(deps(block)).toEqual([]);
  expect(closedByReferences(block)).toEqual([]);
  expect(ignored(block)).toEqual([
    { kind: "dependency", text: "Child-Issues: !123", line: 5, tag: { name: "details", line: 3 } },
    { kind: "github", text: `Closed by ${pr}`, line: 7, tag: { name: "details", line: 3 } },
  ]);
  // A tag opened in prose that a later tag closes is a container across blocks.
  const inline = `Text <span>\n\n**Closed** by [the fix](${pr}).\n\n</span>\n\nDepends on !124`;
  expect(closedByReferences(inline)).toEqual([]);
  expect(deps(inline)).toEqual([124]);
  expect(ignored(inline)).toEqual([{ kind: "github", text: `Closed by ${pr}.`, line: 3, tag: { name: "span", line: 1 } }]);
  const highlights = findIgnoredDirectives(parser.parse(inline))[0]!.highlights;
  expect(highlights.map(({ node, start, end }) => node.value!.slice(start, end)).join("")).toBe("Closed by");
  // Code, quotes and comments are deliberate examples, not reported.
  expect(ignored(`\`<details>\` and \`Closed by ${pr}\`\n\n> Closed by ${pr}\n\n<!-- Closed by ${pr} -->`)).toEqual([]);
  expect(ignoredDirectiveReason({ tag: { name: "label", line: 3 } })).toContain("<label> opened on line 3");
});
