import { describe, expect, test } from "bun:test";
import type { ExternalLink } from "../../shared/plugins";
import { describePullRequest, isPullRequestLink, pullRequestGroups, pullRequestNouns, pullRequestNumber, pullRequests, pullRequestSummary } from "./pull-request-links";

const github = (repository: string, number: number, status = "Merged", title = `PR ${number}`): ExternalLink => ({
  pluginId: "github", externalId: `pull:${number}`, title, url: `https://github.com/${repository}/pull/${number}`, status,
  tone: status === "Merged" ? "success" : status === "Open" ? "info" : "neutral",
});
const review = (url: string, status = "Merged", title = "Reviewed change"): ExternalLink => ({
  pluginId: "r5d", externalId: `review:${url}`, title, url, status, tone: status === "Open" ? "info" : "success",
});
const branch: ExternalLink = {
  pluginId: "r5d", externalId: "branch:https://r5d.example/t/acme/github.com/acme/app/tree/issue/1", title: "issue/1",
  url: "https://r5d.example/t/acme/github.com/acme/app/tree/issue/1", status: "Running", tone: "info", r5d: { kind: "branch", sessions: [] },
};

describe("pull request links", () => {
  test("are GitHub plugin pulls and r5d reviews, not session badges or other links", () => {
    expect(isPullRequestLink(github("acme/app", 1))).toBe(true);
    expect(isPullRequestLink(review("https://github.com/acme/app/pull/2"))).toBe(true);
    expect(isPullRequestLink(branch)).toBe(false);
    expect(isPullRequestLink({ ...github("acme/app", 3), externalId: "issue:3" })).toBe(false);
    expect(pullRequests([branch])).toEqual([]);
  });

  test("show the GitHub number, newest first", () => {
    const pulls = pullRequests([github("acme/app", 10), review("https://github.com/acme/app/pull/13", "Open"), github("acme/app", 11, "Closed")]);
    expect(pulls.map((pull) => [pull.label, pull.state])).toEqual([["#13", "open"], ["#11", "closed"], ["#10", "merged"]]);
  });

  test("name the repository when an issue's pull requests are in several", () => {
    expect(pullRequests([github("acme/app", 21), review("https://github.com/acme/api/pull/7", "Open")]).map((pull) => pull.label))
      .toEqual(["api#7", "app#21"]);
    // Different owners need the owner too; the URL's spelling is kept for display.
    expect(pullRequests([github("Acme/App", 2), review("https://github.com/other/app/pull/5")]).map((pull) => pull.label))
      .toEqual(["Acme/App#2", "other/app#5"]);
  });

  test("keep links from other hosts, without a number, after GitHub's", () => {
    const pulls = pullRequests([review("https://git.example/acme/app/pull/3", "Open", "Mirror"), github("acme/app", 4)]);
    expect(pulls.map((pull) => [pull.label, pull.source, pull.number])).toEqual([["#4", "acme/app", 4], ["PR", "git.example", null]]);
    expect(describePullRequest(pulls[1]!)).toBe("git.example · Mirror · Open");
  });

  test("map statuses to states, keeping unknown ones as text", () => {
    const pulls = pullRequests(["Open", "Draft", "Merged", "Closed", "Approved"].map((status, index) => github("acme/app", index + 1, status)));
    expect(pulls.map((pull) => `${pull.status}:${pull.state}`)).toEqual(["Approved:other", "Closed:closed", "Merged:merged", "Draft:draft", "Open:open"]);
  });

  test("summarize many with work in progress first", () => {
    const pulls = pullRequests([
      ...Array.from({ length: 18 }, (_, index) => github("acme/app", 100 + index)),
      github("acme/app", 200, "Open"), github("acme/app", 201, "Open"),
    ]);
    const summary = pullRequestSummary(pulls);
    expect(summary.lead).toMatchObject({ state: "open", status: "Open", count: 2, tone: "info" });
    expect(summary.text).toBe("2 open, 18 merged");
    expect(pullRequestSummary(pullRequests([github("acme/app", 1, "Draft"), github("acme/app", 2, "Approved"), github("acme/app", 3)])).text)
      .toBe("1 draft, 1 approved, 1 merged");
  });

  test("group by repository in display order", () => {
    const groups = pullRequestGroups(pullRequests([
      github("acme/app", 1), review("https://github.com/acme/api/pull/9"), review("https://git.example/acme/app/pull/3"), github("acme/app", 2),
    ]));
    expect(groups.map((group) => [group.source, group.pulls.map((pull) => pull.number)])).toEqual([
      ["acme/api", [9]], ["acme/app", [2, 1]], ["git.example", [null]],
    ]);
  });

  test("describe a pull request with its repository, title and status", () => {
    expect(describePullRequest(pullRequests([github("acme/app", 12, "Open", "Fix the login loop")])[0]!)).toBe("acme/app#12 · Fix the login loop · Open");
  });

  test("show git-mcp merge requests as MR !12 and its pull requests as #12, apart from GitHub's", () => {
    const gitmcp = (path: string, status = "Open", title = "Change"): ExternalLink => ({
      pluginId: "gitmcp", externalId: `change:${path}`, title, url: `https://git.example.com/${path}`, status, tone: status === "Open" ? "info" : "success",
    });
    expect(isPullRequestLink(gitmcp("acme/app/merge-requests/3"))).toBe(true);
    expect(isPullRequestLink({ ...gitmcp("acme/app/merge-requests/3"), externalId: "other:3" })).toBe(false);
    // MR keeps a merge request's !3 apart from Threadline's own !3 issue references.
    const one = pullRequests([gitmcp("acme/app/merge-requests/3", "Merged", "Cache lanes"), gitmcp("acme/app/pulls/4")]);
    expect(one.map((pull) => [pull.label, pullRequestNumber(pull), pull.noun, pull.state])).toEqual([
      ["#4", "#4", "pull request", "open"], ["MR !3", "MR !3", "merge request", "merged"]]);
    expect(describePullRequest(one[1]!)).toBe("MR acme/app!3 · Cache lanes · Merged");
    expect(pullRequestNouns(one)).toBe("pull requests");
    expect(pullRequestNouns([one[1]!], true)).toBe("MRs");
    // The same repository name on GitHub is another repository; another plugin's URL of that shape is not a change.
    const mixed = pullRequests([gitmcp("acme/app/merge-requests/3"), github("acme/app", 3), review("https://git.example.com/acme/app/merge-requests/9")]);
    expect(mixed.map((pull) => [pull.label, pullRequestNumber(pull), pull.host])).toEqual([
      ["MR acme/app!3", "MR !3", "git.example.com"], ["acme/app#3", "#3", "github.com"], ["PR", "PR", "git.example.com"]]);
    expect(pullRequestGroups(mixed).map((group) => group.key)).toEqual(["git.example.com/acme/app", "github.com/acme/app", "host:git.example.com"]);
  });
});
