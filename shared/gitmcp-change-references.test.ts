import { describe, expect, test } from "bun:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { gitMcpChangeReference, gitMcpChangeUrl } from "./gitmcp-change-references";
import { findDirectiveHighlights, findIgnoredDirectives, type DirectiveNode } from "./markdown-directives";
import { gitMcpClosedByReferences } from "../server/plugins/gitmcp-references";
import { closedByReferences } from "../server/plugins/github-references";
import { markdownReferences } from "../server/markdown-references";
import { parseDirectives } from "../server/mcp-directives";

const parser = unified().use(remarkParse).use(remarkGfm);
const highlights = (body: string) => findDirectiveHighlights(parser.parse(body) as DirectiveNode)
  .map(({ node, start, end, kind }) => [node.value!.slice(start, end), kind]);
const mr = "https://git.example.com/acme/api/merge-requests/12";

describe("git-mcp change references", () => {
  test("are the canonical pages of merge and pull requests on any http(s) host", () => {
    expect(gitMcpChangeReference(mr)).toEqual({ origin: "https://git.example.com", repository: "acme/api", number: 12, kind: "merge_request" });
    expect(gitMcpChangeReference("https://Git.Example.com:443/J.Doe/My_Repo.js/pulls/7/")).toEqual({ origin: "https://git.example.com", repository: "j.doe/my_repo.js", number: 7, kind: "pull_request" });
    expect(gitMcpChangeReference("http://localhost:3001/acme/api/merge-requests/1")?.origin).toBe("http://localhost:3001");
    for (const value of [
      "https://git.example.com/acme/api/merge-requests/12/files", "https://git.example.com/acme/api/merge-requests/12?tab=files",
      "https://git.example.com/acme/api/merge-requests/12#note", "https://user:secret@git.example.com/acme/api/pulls/1",
      "https://git.example.com/acme/api/merge-requests/0", "https://git.example.com/acme/api/merge-requests/abc",
      "https://git.example.com/acme/merge-requests/12", "https://git.example.com/acme/api/-/merge_requests/12",
      "https://git.example.com/acme/../merge-requests/12", "https://github.com/acme/api/pull/12", "ftp://git.example.com/acme/api/pulls/1",
      "https://git.example.com/acme/api/pulls/99999999999999999",
    ]) expect(gitMcpChangeReference(value)).toBeNull();
    expect(gitMcpChangeUrl("https://git.example.com", "acme/api", "pull_request", 3)).toBe("https://git.example.com/acme/api/pulls/3");
  });

  test("Closed by directives follow the GitHub directive's prose rules", () => {
    expect(gitMcpClosedByReferences(`Closed by ${mr}. Also **closed by** <https://git.example.com/acme/api/pulls/13>.`).map((ref) => ref.number)).toEqual([12, 13]);
    expect(gitMcpClosedByReferences(`Closed by [the change](${mr})`).map((ref) => ref.number)).toEqual([12]);
    // Each change once, however its URL spells the kind or the case.
    expect(gitMcpClosedByReferences(`Closed by ${mr}\n\nclosed by https://git.example.com/Acme/API/pulls/12`)).toHaveLength(1);
    for (const body of [`\`Closed by ${mr}\``, `> Closed by ${mr}`, "```\nClosed by " + mr + "\n```", `<div>\n\nClosed by ${mr}\n\n</div>`, `[Closed by ${mr}](https://example.com)`, `Closed by\n\n${mr}`])
      expect(gitMcpClosedByReferences(body)).toEqual([]);
    // GitHub and git-mcp directives never claim each other's URLs.
    const both = `Closed by ${mr} and closed by https://github.com/acme/api/pull/5`;
    expect(gitMcpClosedByReferences(both).map((ref) => ref.number)).toEqual([12]);
    expect(closedByReferences(both)).toEqual([{ repository: "acme/api", number: 5 }]);
    expect(markdownReferences(both, { baseUrl: "https://tracker.example", workspaceSlug: "team" }).changes).toEqual([
      { origin: "https://git.example.com", repository: "acme/api", number: 12, kind: "merge_request" }]);
  });

  test("highlight the keyword as a git-mcp directive, and report one an open element hides", () => {
    expect(highlights(`Closed by ${mr}`)).toEqual([["Closed by", "gitmcp"]]);
    expect(highlights("Closed by https://github.com/acme/api/pull/5")).toEqual([["Closed by", "github"]]);
    expect(highlights("Closed by https://git.example.com/acme/api/tree/main")).toEqual([]);
    const ignored = findIgnoredDirectives(parser.parse(`<details>\n\nClosed by ${mr}\n\n</details>`) as DirectiveNode);
    expect(ignored.map((item) => [item.kind, item.text])).toEqual([["gitmcp", `Closed by ${mr}`]]);
  });

  test("MCP receipts list them with GitHub's, by their page", () => {
    const parsed = parseDirectives(`Closed by https://github.com/acme/api/pull/5\n\nClosed by https://git.example.com/Acme/Api/pulls/12`, { baseUrl: "https://tracker.example", workspaceSlug: "team" });
    expect(parsed.closingPullRequests).toEqual([
      { repository: "acme/api", number: 5, url: "https://github.com/acme/api/pull/5" },
      { repository: "acme/api", number: 12, url: "https://git.example.com/acme/api/pulls/12" },
    ]);
  });
});
