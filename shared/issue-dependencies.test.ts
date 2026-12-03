import { describe, expect, test } from "bun:test";
import { extractDependencyNumbers } from "./issue-dependencies";

const context = { baseUrl: "https://issues.example.com", workspaceSlug: "my-workspace" };
const parse = (body: string) => extractDependencyNumbers(body, context);

describe("dependency directives", () => {
  test("accepts every requested inline, heading and emphasis form", () => {
    const forms = [
      "depends on !123", "Depends on !123", "Dependencies: !123", "Blocked by !123", "BLOCKERS !123",
      "Depends on:\n * !123", "Depends on:\n - !123", "# Depends on:\n - !123",
      "###### Depends on:\n - !123", "###### Depends on\n - !123", "*Depends on*\n - !123",
      "*dependencies:*\n - !123", "**Blocked by:**\n - !123",
    ];
    for (const body of forms) expect(parse(body)).toEqual([123]);
    expect(parse("depends on !123, !124,!125, !126")).toEqual([123, 124, 125, 126]);
  });

  test("accepts child-issues with the same inline, heading, emphasis and list forms", () => {
    const forms = [
      "child-issues: !123", "CHILD-ISSUES !123", "Child-Issues: !123,!124",
      "child-issues:\n - !123\n - !124", "*child-issues:*\n 1. !123\n 2. !124",
      "**Child-Issues:** !123, !124",
      ...Array.from({ length: 6 }, (_, i) => `${"#".repeat(i + 1)} Child-Issues:\n - !123\n - !124`),
    ];
    for (const body of forms) {
      expect(parse(body)).toEqual(body.includes("!124") ? [123, 124] : [123]);
    }
    expect(parse(`Child-Issues: ${context.baseUrl}/w/my-workspace/issues/123, [review][target]\n\n[target]: ${context.baseUrl}/w/my-workspace/issues/124`)).toEqual([123, 124]);
    expect(parse("child-issues: !123,!124\nDependencies: !123\nBlocked by !124")).toEqual([123, 124]);
  });

  test.each(["depends on", "Dependencies", "CHILD-ISSUES", "Blocked by", "blockers"])("accepts %s in prose, with or without a colon", (directive) => {
    for (const colon of ["", ":"]) {
      const text = `Some sentence mentioning !99 which ${directive}${colon} !123, !124.`;
      for (const body of [text, `# ${text}`, `- ${text}`, `Context **${directive}${colon}** !123, !124.`]) {
        expect(parse(body)).toEqual([123, 124]);
      }
      expect(parse(`Some context (${directive}${colon} !123).`)).toEqual([123]);
      expect(parse(`Some context ${directive}${colon}\n- !123\n- !124`)).toEqual([123, 124]);
      expect(parse(`Some context ${directive}${colon} ${context.baseUrl}/w/my-workspace/issues/123, [review][target].\n\n[target]: ${context.baseUrl}/w/my-workspace/issues/124`)).toEqual([123, 124]);
    }
  });

  test("matches complete directive phrases, not parts of words", () => {
    for (const directive of ["depends on", "dependencies", "child-issues", "blocked by", "blockers"]) {
      for (const prefix of ["not", "é", "字", "1", "_", "pre-", "a\u0301"]) {
        expect(parse(`Context ${prefix}${directive} !123`)).toEqual([]);
      }
      for (const suffix of ["x", "é", "-extra", "_extra", "1"]) {
        expect(parse(`Context ${directive}${suffix} !123`)).toEqual([]);
      }
    }
    expect(parse("Some sentence that should be fixed which depends on !123")).toEqual([123]);
    expect(parse("Context depends on !123 and is blocked by !124; dependencies !125.")).toEqual([123, 124, 125]);
  });

  test("keeps prose directives within their lines, blocks and table cells", () => {
    expect(parse("Context depends on !123\nRelated !124\n\n- !125")).toEqual([123]);
    expect(parse("Context depends\n\non !123")).toEqual([]);
    expect(parse("| Context depends on !123 | Related !124 |\n| --- | --- |")).toEqual([123]);
    expect(parse("| Context depends | on !123 |\n| --- | --- |")).toEqual([]);
    expect(parse("| Context depends on | !123 |\n| --- | --- |\n| unrelated | !124 |\n\n- !125")).toEqual([]);
  });

  test("child-issues keeps dependency exclusions and directive boundaries", () => {
    expect(parse("See child-issues: !123\n\nchild-issues-extra: !124\n\nchild-issuesx: !125")).toEqual([123]);
    expect(parse("```md\nchild-issues: !123\n```\n\n> child-issues: !124\n\n    child-issues: !125\n\n`child-issues: !126`\n\n<!-- child-issues: !127 -->")).toEqual([]);
    expect(parse(`Child-Issues: \`!123\`, [!124](https://elsewhere.example), ${context.baseUrl}/w/other-workspace/issues/125, https://elsewhere.example/w/my-workspace/issues/126, !127`)).toEqual([127]);
    expect(parse("Child-Issues:\n - !123\n\n## Other work\n - !124\n\nChild-Issues: !0, !01, !123abc, !123-abc, !12.5, !9007199254740992")).toEqual([123]);
  });

  test("accepts the bold inline parent-issue template", () => {
    expect(parse("**Depends on:** !123")).toEqual([123]);
    expect(parse("# Parent issue\n\n**Depends on:** !123, !124, !125")).toEqual([123, 124, 125]);
  });

  test("resolves same-instance/workspace URL and Markdown link references", () => {
    expect(parse(`*Dependencies:*\n - !123\n - ${context.baseUrl}/w/my-workspace/issues/124\n - [Design review](${context.baseUrl}/w/my-workspace/issues/125)`)).toEqual([123, 124, 125]);
    expect(parse(`Depends on [review][target]\n\n[target]: ${context.baseUrl}/w/my-workspace/issues/124`)).toEqual([124]);
    expect(parse(`Depends on https://elsewhere.example/w/my-workspace/issues/123, ${context.baseUrl}/w/another-workspace/issues/124`)).toEqual([]);
    expect(parse(`Depends on [!123](https://elsewhere.example), !124`)).toEqual([124]);
  });

  test("does not turn code, quotes, HTML, or ordinary references into dependencies", () => {
    expect(parse("See !123\n\n```md\nDepends on !124\n```\n\n> Depends on !125\n\n    Depends on !126\n\n`Depends on !127`\n\n<!-- Depends on !128 -->")).toEqual([]);
    expect(parse("Depends on `!123`, !124")).toEqual([124]);
    expect(parse("```md\n# Depends on\n - !123")).toEqual([]);
  });

  test("keeps headings and soft lines from absorbing unrelated prose", () => {
    expect(parse("# Examples\n\nDepends on !123\nBlockers !124\nSee !125\n\n# Depends on\n - !126\n\nRelated !127\n\n - !128")).toEqual([123, 124, 126]);
    expect(parse("Depends on:\n - !123\n + !124\n\n## Other work\n - !125")).toEqual([123, 124]);
  });

  test("deduplicates numbers and rejects malformed/unsafe identifiers", () => {
    expect(parse("Depends on !123,!123, !124\n\nBlockers !124")).toEqual([123, 124]);
    expect(parse("Depends on !0, !01, !123abc, !123-abc, !12.5, !9007199254740992, !456")).toEqual([456]);
  });
});


describe("dependency excluded-content safety", () => {
const extract = (body: string) => extractDependencyNumbers(body, { baseUrl: "https://issues.example", workspaceSlug: "team" });

test.each([
  "Depends `example` on !123",
  "Context depends `example` on !123",
  "Context depends <!-- note --> on !123",
  "Context `depends on !123`",
  "Context <span>depends on !123</span>",
  "Context <span>**depends on !123**</span>",
  "Context [depends on !123](https://example.com)",
  "Context ![depends on !123](https://example.com/image.png)",
  "> Context depends on !123",
  "```md\nContext depends on !123\n```",
  "    Context depends on !123",
  "Depends <!-- note --> on !123",
  "<div>\n\nDepends on !123\n\n</div>",
  "<span>Depends on !123</span>",
  "Text <span>\n\nDepends on !123\n\n</span>",
  "`Depends on !123`",
  "```md\nDepends on !123\n```",
  "    Depends on !123",
  "> Depends on !123",
  "Depends on\n\n> example\n\n- !123",
  "Depends on\n\n```\nexample\n```\n\n- !123",
  "Depends on\n\n<div>\n\n- !123\n\n</div>",
  "# Depends `example` on\n\n- !123",
  "Depends on\n\n- > example\n\n  !123",
])("does not create dependencies from excluded examples: %s", (body) => {
  expect(extract(body)).toEqual([]);
});

test.each([
  "Depends on !123, !124,!125",
  "*Depends on:*\n- !123\n- !124\n- !125",
  "## Dependencies\n- !123\n  - !124\n  - !125",
  "Blocked by !123\nBlockers: !124, !125",
  "Depends on\n\n- !123\n  !124\n  !125",
  "Dependencies\n\n- !123\n+ !124\n* !125",
  "Depends on [first](https://issues.example/w/team/issues/123), <https://issues.example/w/team/issues/124>, https://issues.example/w/team/issues/125",
])("preserves dependency formats: %s", (body) => {
  expect(extract(body)).toEqual([123, 124, 125]);
});

test("does not lose safe prose before/after excluded content", () => {
  expect(extract("Context `example` then depends on !123")).toEqual([123]);
  expect(extract("Context <span>depends on !999</span> then depends on !123")).toEqual([123]);
  expect(extract("Context depends on `!999`, !123")).toEqual([123]);
  expect(extract("Depends on `!999`, !123")).toEqual([123]);
  expect(extract("Depends on `example` !123")).toEqual([123]);
  expect(extract("Depends on `example`\n\n- !123")).toEqual([123]);
  expect(extract("Depends on\n\n- `example` !123")).toEqual([123]);
  expect(extract("Depends on !123 `example` !999\n\nDepends on !124")).toEqual([123, 124, 999]);
  expect(extract("<div>\n\nDepends on !999\n\n</div>\n\nDepends on !123")).toEqual([123]);
  expect(extract("<!-- <span> -->\n\nDepends on !123")).toEqual([123]);
  expect(extract("Depends on\n\n- <span>!999</span>\n- !123")).toEqual([123]);
});

});
