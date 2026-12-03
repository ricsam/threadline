import { describe, expect, test } from "bun:test";
import { appendIssueMentions, extractMentionUserIds, MENTION_PREFIX_MAX_LENGTH, mentionLine, mentionPrefixProblem } from "./mentions";
import { deriveIssueTitle } from "./issue-content";

const alex = { id: "00000000-0000-4000-8000-00000000000a", name: "Alex" };
const sam = { id: "00000000-0000-4000-8000-00000000000b", name: "Sam" };
const kim = { id: "00000000-0000-4000-8000-00000000000c", name: "Kim" };
const link = (user: { id: string; name: string }) => `[@${user.name}](mention:${user.id})`;

describe("mention lines", () => {
  test("without text, mentions are separated by spaces", () => {
    expect(mentionLine([alex, sam])).toBe(`${link(alex)} ${link(sam)}`);
  });

  test("text comes first and the mentions follow, comma-separated, in the given order", () => {
    expect(mentionLine([sam, alex, kim], "  Implemented by:  ")).toBe(`Implemented by: ${link(sam)}, ${link(alex)}, ${link(kim)}`);
    expect(mentionLine([alex, alex, sam], "Reviewed by")).toBe(`Reviewed by ${link(alex)}, ${link(sam)}`);
  });

  test("ordinary text and inline Markdown are accepted", () => {
    for (const prefix of ["", "   ", "Implemented by:", "**Implemented** by:", "Fixed in v2.0 (backend) by", "Thanks!", "Closes !12 — done by", "[Implemented by", "*Implemented by", "`unclosed code span:", "Shipped in #release-2 by", "    Indented by:", "--- by", "[ref]: https://example.com"])
      expect(mentionPrefixProblem(prefix, [alex, sam])).toBe("");
  });

  test("text that would start another block, or hide the mentions, is refused", () => {
    for (const prefix of ["# Implemented by:", "## Done", "- Implemented by:", "* Done by", "1. Done by", "> Implemented by", "```", "~~~ js", "<div>", "<!-- note"])
      expect(mentionPrefixProblem(prefix, [alex])).toContain("ordinary text");
    // A backtick in the text pairs with one in a teammate's name, swallowing the mention.
    expect(mentionPrefixProblem("`Done by", [{ ...alex, name: "Al`ex" }])).toContain("code span or link open");
    expect(mentionPrefixProblem("Implemented\nby:", [alex])).toContain("one line");
    expect(mentionPrefixProblem("x".repeat(MENTION_PREFIX_MAX_LENGTH), [alex])).toBe("");
    expect(mentionPrefixProblem("x".repeat(MENTION_PREFIX_MAX_LENGTH + 1), [alex])).toContain(`${MENTION_PREFIX_MAX_LENGTH} characters`);
  });

  test("without teammates yet, the text is checked in front of a stand-in mention", () => {
    expect(mentionPrefixProblem("# Heading", [])).toContain("ordinary text");
    expect(mentionPrefixProblem("Implemented by:", [])).toBe("");
    expect(mentionPrefixProblem("x".repeat(MENTION_PREFIX_MAX_LENGTH + 1), [])).not.toBe("");
  });
});

describe("appending mentions", () => {
  const body = `# Ship it\n\nDetails mention ${link(alex)} already.`;

  test("without text, only teammates the body does not mention yet are added", () => {
    expect(appendIssueMentions(body, "Ship it", [alex, sam, kim])).toBe(`${body}\n\n${link(sam)} ${link(kim)}\n`);
    expect(appendIssueMentions(body, "Ship it", [alex])).toBe(body);
  });

  test("with text, one line names every chosen teammate, including ones already mentioned", () => {
    const updated = appendIssueMentions(body, "Ship it", [alex, sam], "Implemented by:");
    expect(updated).toBe(`${body}\n\nImplemented by: ${link(alex)}, ${link(sam)}\n`);
    expect(extractMentionUserIds(updated)).toEqual([alex.id, sam.id].sort());
    expect(deriveIssueTitle(updated)).toBe("Ship it");
  });

  test("with text, repeating the same line changes nothing, but another line is added", () => {
    const once = appendIssueMentions(body, "Ship it", [alex, sam], "Implemented by:");
    expect(appendIssueMentions(once, "Ship it", [alex, sam], " Implemented by: ")).toBe(once);
    const reordered = appendIssueMentions(once, "Ship it", [sam, alex], "Implemented by:");
    expect(reordered).toBe(`${once}\n\nImplemented by: ${link(sam)}, ${link(alex)}\n`);
    expect(appendIssueMentions(once, "Ship it", [kim], "Reviewed by:")).toBe(`${once}\n\nReviewed by: ${link(kim)}\n`);
  });

  test("an existing line inside a paragraph counts; one inside code does not", () => {
    const line = `Implemented by: ${link(alex)}`;
    const inParagraph = `# Ship it\n\nNotes first\n${line}\nmore notes`;
    expect(appendIssueMentions(inParagraph, "Ship it", [alex], "Implemented by:")).toBe(inParagraph);
    const inCode = `# Ship it\n\n\`\`\`\n${line}\n\`\`\``;
    expect(appendIssueMentions(inCode, "Ship it", [alex], "Implemented by:")).toBe(`${inCode}\n\n${line}\n`);
  });

  test("an unclosed block at the end moves the line below the heading, keeping every byte", () => {
    const fenced = "# Ship it\n\nLog:\n```\nstill open";
    const updated = appendIssueMentions(fenced, "Ship it", [alex, sam], "Implemented by:");
    expect(updated).toBe(`# Ship it\n\n\nImplemented by: ${link(alex)}, ${link(sam)}\n\n\nLog:\n\`\`\`\nstill open`);
    expect(deriveIssueTitle(updated)).toBe("Ship it");
    // Without a leading heading the stored title is written above the line.
    const untitled = "Log:\n```\nstill open";
    expect(appendIssueMentions(untitled, "Stored title", [alex], "Implemented by:"))
      .toBe(`# Stored title\n\nImplemented by: ${link(alex)}\n\n${untitled}`);
    // The line is added even when the swallowed part already mentions everyone.
    const swallowed = `# Ship it\n\n${link(alex)}\n\n<!--\nopen comment`;
    expect(appendIssueMentions(swallowed, "Ship it", [alex], "Implemented by:"))
      .toBe(`# Ship it\n\n\nImplemented by: ${link(alex)}\n\n\n${link(alex)}\n\n<!--\nopen comment`);
  });

  test("refuses text that cannot introduce a mention line", () => {
    expect(() => appendIssueMentions(body, "Ship it", [alex], "# Heading")).toThrow("ordinary text");
    expect(() => appendIssueMentions(body, "Ship it", [alex], "a\nb")).toThrow("one line");
  });
});
