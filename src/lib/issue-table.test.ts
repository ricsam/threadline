import { describe, expect, test } from "bun:test";
import type { Issue, Project, User } from "../../shared/types";
import type { IssueBoardLane } from "./issue-board-lanes";
import { initialIssueTableState, issueTableRows, nextIssueSort } from "./issue-table";

const make = (number: number, deadline?: string, direct?: string, rank = 0): Issue => ({
  id: String(number), number, title: `Issue ${number}`, state: "open", labels: [], taggedUserIds: [],
  createdAt: "2026-01-01T00:00:00Z", deadline: deadline ? { at: deadline, inherited: true, source: null } : null,
  deadlineAt: direct ?? null, workspaceId: "test", workspaceSlug: "test", access: "full", projectId: null,
  body: `# Issue ${number}`, authorId: "author", closedAt: null, closedById: null, updatedAt: "2026-01-01T00:00:00Z", rank,
});
const early = "2026-10-25T00:00:00Z", late = "2026-11-25T00:00:00Z";
describe("deadline table sorting", () => {
  for (const sort of ["timeLeft", "deadline"] as const) {
    test(`${sort} sorts effective instants with missing dates last in either direction`, () => {
      const issues = [make(1), make(2, late, early), make(3, early, late), make(4, "invalid"), make(5, early)];
      const rows = (direction: "ascending" | "descending") => issueTableRows(issues, [], { ...initialIssueTableState, sort, direction }).map(issue => issue.number);
      expect(rows("ascending")).toEqual([3, 5, 2, 1, 4]);
      expect(rows("descending")).toEqual([2, 3, 5, 1, 4]);
      expect(issues.map(issue => issue.number)).toEqual([1, 2, 3, 4, 5]);
    });
  }
});
describe("sorting columns that can be empty", () => {
  const rows = (issues: Issue[], sort: "lane" | "project" | "labels" | "tagged", direction: "ascending" | "descending", options: { projects?: Project[]; users?: User[]; lanes?: Map<string, IssueBoardLane> } = {}) =>
    issueTableRows(issues, options.users ?? [], { ...initialIssueTableState, sort, direction }, options.projects, options.lanes).map(issue => issue.number);
  test("issues that are not on a project board come last in either direction, not among lanes starting with N", () => {
    const issues = [make(1), make(2), make(3), make(4), make(5)];
    const lane = (value: string, label: string): IssueBoardLane => ({ value, label, hidden: false });
    const lanes = new Map([["2", lane("todo", "todo")], ["3", lane("custom_a", "next")], ["5", lane("done", "done")]]);
    expect(rows(issues, "lane", "ascending", { lanes })).toEqual([5, 3, 2, 1, 4]);
    expect(rows(issues, "lane", "descending", { lanes })).toEqual([2, 3, 5, 1, 4]);
  });
  test("issues without a project, tags or tagged users come last in either direction", () => {
    const projects = [{ id: "p-alpha", name: "Alpha" }, { id: "p-zulu", name: "Zulu" }] as Project[];
    const users = [{ id: "u-ann", name: "Ann" }, { id: "u-zed", name: "Zed" }] as User[];
    const issues = [make(1), { ...make(2), projectId: "p-zulu", labels: ["zebra"], taggedUserIds: ["u-zed"] }, make(3), { ...make(4), projectId: "p-alpha", labels: ["bug"], taggedUserIds: ["u-ann"] }];
    for (const sort of ["project", "labels", "tagged"] as const) {
      expect(rows(issues, sort, "ascending", { projects, users })).toEqual([4, 2, 1, 3]);
      expect(rows(issues, sort, "descending", { projects, users })).toEqual([2, 4, 1, 3]);
    }
  });
});
describe("rank table sorting", () => {
  test("sorts by rank, including negative ranks, with equal ranks by number in either direction", () => {
    const issues = [make(1, undefined, undefined, 0), make(2, undefined, undefined, -3), make(3, undefined, undefined, 5), make(4, undefined, undefined, 0), make(5, undefined, undefined, 12)];
    const rows = (direction: "ascending" | "descending") => issueTableRows(issues, [], { ...initialIssueTableState, sort: "rank", direction }).map(issue => issue.number);
    expect(rows("descending")).toEqual([5, 3, 1, 4, 2]);
    expect(rows("ascending")).toEqual([2, 1, 4, 3, 5]);
  });
  test("the first click on Rank shows the highest rank first; other columns start ascending", () => {
    expect(nextIssueSort({ sort: "number", direction: "ascending" }, "rank")).toEqual({ sort: "rank", direction: "descending" });
    expect(nextIssueSort({ sort: "rank", direction: "descending" }, "rank")).toEqual({ sort: "rank", direction: "ascending" });
    expect(nextIssueSort({ sort: "rank", direction: "ascending" }, "rank")).toEqual({ sort: "rank", direction: "descending" });
    expect(nextIssueSort({ sort: "rank", direction: "descending" }, "title")).toEqual({ sort: "title", direction: "ascending" });
    expect(nextIssueSort({ sort: "title", direction: "ascending" }, "title")).toEqual({ sort: "title", direction: "descending" });
  });
});
