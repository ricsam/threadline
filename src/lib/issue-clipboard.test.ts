import { describe, expect, test } from "bun:test";
import type { Issue } from "../../shared/types";
import type { ExternalLink } from "../../shared/plugins";
import { issuesToMarkdown } from "./issue-clipboard";
import { extractDependencyNumbers } from "../../shared/issue-dependencies";
import { closedByReferences } from "../../server/plugins/github-references";

const issue: Issue = {
  id: "99", number: 12, workspaceId: "w", workspaceSlug: "team", projectId: "p", access: "read",
  title: "Fix login", body: "Private implementation details should not be copied", state: "open",
  labels: ["bug", "auth"], taggedUserIds: ["u"], authorId: "u", closedAt: null, closedById: null, rank: 0,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const context = { origin: "https://issues.example.test", projects: [{ id: "p", name: "Web app" }], users: [{ id: "u", name: "Alex" }] };
const pr: ExternalLink = { pluginId: "github", externalId: "1", title: "acme/web#42", url: "https://github.com/acme/web/pull/42", status: "Open", tone: "info" };

describe("selected issue Markdown", () => {
  test("exports canonical workspace number links and compact card metadata", () => {
    expect(issuesToMarkdown([{ ...issue, externalLinks: [pr] }], { ...context, lanes: new Map([[issue.id, { label: "Review" }]]) })).toBe(
      "- [!12 Fix login](https://issues.example.test/w/team/issues/12)\n" +
      "  - Open · Project: `Web app` · Lane: `Review` · Tags: `bug`, `auth` · Mentioned: `Alex`\n" +
      "  - Links: [acme/web\\#42](https://github.com/acme/web/pull/42) (`Open`)",
    );
  });
  test("preserves input ordering, deduplicates selections and handles empty selection", () => {
    const second = { ...issue, id: "100", number: 13, state: "closed" as const, closeReason: "not_planned" as const };
    const result = issuesToMarkdown([second, issue, second], context);
    expect(result.indexOf("!13")).toBeLessThan(result.indexOf("!12"));
    expect(result.match(/^- /gm)).toHaveLength(2);
    expect(result).toContain("Closed (not planned)");
    expect(issuesToMarkdown([], context)).toBe("");
  });
  test("escapes Markdown and newlines without corrupting destinations", () => {
    const result = issuesToMarkdown([{ ...issue, workspaceSlug: "team space", title: "[Link](evil)\n*next* <html>", externalLinks: [{ ...pr, url: "https://example.test/pull/(42)" }] }], context);
    expect(result).toContain("\\[Link\\](evil) \\*next\\* \\<html\\>");
    expect(result).toContain("/w/team%20space/issues/12");
    expect(result).toContain("https://example.test/pull/%2842%29");
    expect(result.split("\n")).toHaveLength(3);
  });
  test("omits bodies, unknown people/project identifiers, and unsafe links", () => {
    const result = issuesToMarkdown([{ ...issue, externalLinks: ["javascript:alert(1)", "data:text/plain,test", "https://user:password@example.test/"].map(url => ({ ...pr, url })) }], { ...context, users: [], projects: [] });
    expect(result).not.toContain(issue.body);
    expect(result).not.toContain("Project:");
    expect(result).not.toContain("Mentioned:");
    expect(result).not.toContain("Links:");
  });
  test("uses refreshed card links, including removals, and deduplicates URLs", () => {
    const refreshed = { ...pr, status: "Merged" };
    const result = issuesToMarkdown([{ ...issue, externalLinks: [pr] }], { ...context, externalLinks: new Map([[issue.id, [refreshed, refreshed]]]) });
    expect(result).toContain("(`Merged`)");
    expect(result.match(/pull\/42/g)).toHaveLength(1);
    expect(issuesToMarkdown([{ ...issue, externalLinks: [pr] }], { ...context, externalLinks: new Map([[issue.id, []]]) })).not.toContain("Links:");
  });
  test("metadata stays passive when pasted back into Threadline, including backticks", () => {
    const names = ["Dependencies !123", "Closed by https://github.com/acme/web/pull/42", "` Dependencies !123 `` Closed by https://github.com/acme/web/pull/42 `"];
    for (const name of names) {
      const result = issuesToMarkdown([{ ...issue, labels: [name], externalLinks: [{ ...pr, status: name }] }], {
        ...context, projects: [{ id: "p", name }], users: [{ id: "u", name }], lanes: new Map([[issue.id, { label: name }]]),
      });
      expect(extractDependencyNumbers(result, { baseUrl: context.origin, workspaceSlug: "team" })).toEqual([]);
      expect(closedByReferences(result)).toEqual([]);
    }
  });
  test("limits tags/mentions, marks private drafts, and uses effective exact deadlines", () => {
    const result = issuesToMarkdown([{ ...issue, state: "draft", projectId: null, labels: ["a", "b", "c", "d"], taggedUserIds: ["u", "v", "w", "x"], deadlineAt: "2030-02-01T00:00:00Z", deadline: { at: "2030-01-01T12:30:00+02:00" } as Issue["deadline"] }], { ...context, users: ["u", "v", "w", "x"].map(id => ({ id, name: id.toUpperCase() })) });
    expect(result).toContain("Draft (private) · Project: `No project`");
    expect(result).toContain("Due: 2030-01-01T10:30:00.000Z");
    expect(result).toContain("Tags: `a`, `b`, `c` (+1 more)");
    expect(result).toContain("Mentioned: `U`, `V`, `W` (+1 more)");
    expect(issuesToMarkdown([{ ...issue, deadlineAt: "2030-01-01T00:00:00Z", deadline: null }], context)).not.toContain("Due:");
  });
});
