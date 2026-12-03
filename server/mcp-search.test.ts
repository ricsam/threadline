import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { listSearchComments, MAX_SEARCH_COMMENTS, MAX_SEARCH_COMMENT_CHARS } from "./mcp-search-data";
import type { BoardSettings, Issue, User } from "../shared/types";
import { searchIssues } from "./mcp-search";

const issue = (id: number, title: string, body = "", extra: Partial<Issue> = {}): Issue => ({
  id: String(id), number: id, projectId: "project", workspaceId: "workspace", workspaceSlug: "workspace",
  access: "full", title, body, state: "open", labels: [], taggedUserIds: [], authorId: "author", rank: 0,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", closedAt: null, closedById: null, ...extra,
});
const board: BoardSettings = { lanes: ["todo"], customLanes: [], laneLabels: { in_progress: "review" }, cards: [
  { issueId: "1", lane: "in_progress" }, { issueId: "2", lane: "todo" },
] };

describe("compact MCP search", () => {
  test("AND words match in any order and title relevance wins over recency", () => {
    const issues = [issue(1, "worker transfer"), issue(2, "worker", "transfer", { updatedAt: "2026-02-01T00:00:00.000Z" }),
      issue(3, "other", "transfer then worker"), issue(4, "transfer only")];
    const result = searchIssues(issues, {}, { text: "TRANSFER worker" }, "scope");
    expect(result.issues.map((i) => i.id)).toEqual(["1", "2", "3"]);
    expect(searchIssues(issues, {}, { text: "worker transfer", searchIn: "title" }, "scope").total).toBe(1);
  });

  test("bounded summaries exclude full content and focus the matching excerpt", () => {
    const issues = Array.from({ length: 55 }, (_, i) => issue(i + 1, "Example", `${"padding ".repeat(9000)}needle${" more".repeat(100)}`));
    const result = searchIssues(issues, {}, { text: "needle" }, "scope");
    expect(result.total).toBe(55);
    expect(result.issues).toHaveLength(20);
    expect(result.nextCursor).not.toBeNull();
    for (const row of result.issues) {
      expect(row).not.toHaveProperty("body");
      expect(row).not.toHaveProperty("comments");
      expect(row.snippet.length).toBeLessThanOrEqual(200);
      expect(row.snippet).toContain("needle");
    }
    expect(JSON.stringify(result).length).toBeLessThan(12000);
    expect(searchIssues(issues, {}, { limit: 100 }, "scope").issues).toHaveLength(50);
  });

  test("keysets survive removed anchors and reject changed scope, filters and malformed cursors", () => {
    const issues = [issue(1, "worker transfer"), issue(2, "worker transfer"), issue(3, "worker transfer")];
    const first = searchIssues(issues, {}, { text: "worker transfer", limit: 1 }, "scope");
    expect(first.issues[0]!.id).toBe("3");
    const next = searchIssues(issues.slice(0, 2), {}, { text: " TRANSFER worker worker ", cursor: first.nextCursor!, limit: 2 }, "scope");
    expect(next.issues.map((i) => i.id)).toEqual(["2", "1"]);
    expect(next.nextCursor).toBeNull();
    for (const [scope, input] of [
      ["other", { text: "worker transfer", cursor: first.nextCursor! }],
      ["scope", { text: "worker", cursor: first.nextCursor! }],
      ["scope", { text: "worker transfer", state: "closed" as const, cursor: first.nextCursor! }],
      ["scope", { cursor: "garbage" }],
      ["scope", { cursor: "x".repeat(1025) }],
    ] as const) expect(() => searchIssues(issues, {}, input, scope)).toThrow("cursor");
  });

  test("comment references match in all and comments modes with compact provenance", () => {
    const issues = [issue(1, "dependency"), issue(2, "!201", "# !201\nNo dependency here")];
    const comments = [{ id: "10", issueId: "1", body: "Depends on !201 and https://github.com/org/repo/pull/60" },
      { id: "11", issueId: "999", body: "secret !201" }];
    const all = searchIssues(issues, {}, { text: "!201" }, "scope", comments);
    expect(all.issues.map((row) => row.id)).toEqual(["2", "1"]);
    expect(all.issues[0]!.match).toEqual({ source: "title" });
    expect(all.issues[0]!.snippet).toBe("");
    expect(all.issues[1]!.match).toEqual({ source: "comment", commentId: "10" });
    expect(all.issues[1]!.snippet).toContain("Depends on !201");
    expect(searchIssues(issues, {}, { text: "pull/60", searchIn: "comments" }, "scope", comments).issues.map((row) => row.id)).toEqual(["1"]);
    expect(searchIssues(issues, {}, { text: "pull/60", searchIn: "title" }, "scope", comments).total).toBe(0);
    expect(searchIssues(issues, {}, { text: "secret" }, "scope", comments).total).toBe(0);
  });

  test("AND words may span sources; comments mode never matches issue title/body", () => {
    const issues = [issue(1, "worker", "# worker\ntransfer")];
    const comments = [{ id: "10", issueId: "1", body: "Comment NEEDLE" }, { id: "11", issueId: "1", body: "another reference" }];
    expect(searchIssues(issues, {}, { text: "worker transfer needle" }, "scope", comments).total).toBe(1);
    expect(searchIssues(issues, {}, { text: "needle reference", searchIn: "comments" }, "scope", comments).total).toBe(1);
    expect(searchIssues(issues, {}, { text: "worker needle", searchIn: "comments" }, "scope", comments).total).toBe(0);
  });

  test("snippets omit title headings and center body or comment matches", () => {
    const issues = [issue(1, "Title needle", `# Title needle\n\n${"padding ".repeat(100)}bodyneedle tail`)];
    const body = searchIssues(issues, {}, { text: "bodyneedle" }, "scope").issues[0]!;
    expect(body.match).toEqual({ source: "body" });
    expect(body.snippet).toContain("bodyneedle");
    expect(body.snippet).not.toContain("Title needle");
    const comment = searchIssues(issues, {}, { text: "reference" }, "scope", [
      { id: "10", issueId: "1", body: `${"padding ".repeat(100)}reference${" tail".repeat(100)}` },
    ]).issues[0]!;
    expect(comment.snippet.length).toBeLessThanOrEqual(200);
    expect(comment.snippet).toContain("reference");
    const empty = searchIssues([issue(2, "Only title", "# Only title")], {}, {}, "scope").issues[0]!;
    expect(empty.snippet).toBe("");
    expect(empty.match).toBeNull();
  });

  test("plain and Setext titles are omitted, but unmatched headings remain searchable", () => {
    for (const body of ["Title\n\nDetails", "Title\n=====\nDetails", "Title\n-----\nDetails", "# Title #\nDetails"]) {
      const row = searchIssues([issue(1, "Title", body)], {}, {}, "scope").issues[0]!;
      expect(row.snippet).toBe("Details");
      expect(searchIssues([issue(1, "Title", body)], {}, { text: "Title" }, "scope").total).toBe(1);
    }
    for (const body of ["# Unmatched needle\nDetails", "Unmatched needle\n===\nDetails"]) {
      const row = searchIssues([issue(1, "Title", body)], {}, { text: "needle" }, "scope").issues[0]!;
      expect(row.snippet).toContain("needle");
      expect(row.match).toEqual({ source: "body" });
    }
  });

  test("comment searches retain filters and mode-bound pagination", () => {
    const issues = [issue(1, "A", "", { labels: ["bug"] }), issue(2, "B", "", { labels: ["bug"] }), issue(3, "C")];
    const comments = issues.map((i) => ({ id: i.id, issueId: i.id, body: "needle" }));
    const input = { text: "needle", searchIn: "comments" as const, tag: "bug", limit: 1 };
    const first = searchIssues(issues, {}, input, "scope", comments);
    expect(first.total).toBe(2);
    expect(first.issues[0]!.id).toBe("2");
    expect(searchIssues(issues, {}, { ...input, cursor: first.nextCursor! }, "scope", comments).issues[0]!.id).toBe("1");
    expect(() => searchIssues(issues, {}, { ...input, searchIn: "all", cursor: first.nextCursor! }, "scope", comments)).toThrow("cursor");
  });

  test("batch comments enforce workspace, project grants, author-only access and draft privacy", () => {
    const db = new Database(":memory:");
    try {
      db.exec(`CREATE TABLE workspaces(id TEXT,ownerId TEXT);
        INSERT INTO workspaces VALUES ('w',NULL),('other',NULL);
        CREATE TABLE projects(id TEXT,workspaceId TEXT,ownerId TEXT);
        CREATE TABLE project_editors(projectId TEXT,userId TEXT);
        CREATE TABLE workspace_members(workspaceId TEXT,userId TEXT,role TEXT,defaultAccess TEXT);
        CREATE TABLE workspace_project_access(workspaceId TEXT,userId TEXT,projectId TEXT,access TEXT);
        CREATE TABLE issues(id INTEGER,workspaceId TEXT,projectId TEXT,authorId TEXT,isDraft INTEGER);
        CREATE TABLE comments(id INTEGER,issueId INTEGER,body TEXT,createdAt TEXT);
        INSERT INTO projects VALUES ('read','w',NULL),('denied','w',NULL),('own','w',NULL),('elsewhere','other',NULL);
        INSERT INTO workspace_members VALUES ('w','u','member','read');
        INSERT INTO workspace_project_access VALUES ('w','u','denied','none'),('w','u','own','create-issue');
        INSERT INTO issues VALUES (1,'w','read','other',0),(2,'w','denied','u',0),(3,'w','own','other',0),
          (4,'w','own','u',0),(5,'w','read','other',1),(6,'w','read','u',1),(7,'other','elsewhere','u',0),(8,'w',NULL,'other',0);
        INSERT INTO comments SELECT id,id,'needle','2026-01-01' FROM issues;`);
      const user: User = { id: "u", role: "member", workspaceId: "w", name: "User", email: "u@example.test", createdAt: "2026-01-01" };
      expect(listSearchComments(db, user).map((c) => c.issueId)).toEqual(["1", "4", "6", "8"]);
      expect(listSearchComments(db, user, "read").map((c) => c.id)).toEqual(["1", "6"]);
      expect(listSearchComments(db, user, null).map((c) => c.id)).toEqual(["8"]);
      expect(listSearchComments(db, user, "elsewhere")).toEqual([]);
      expect(listSearchComments(db, { ...user, role: "admin" }).map((c) => c.id)).toEqual(["1", "2", "3", "4", "6", "8"]);
      // A project's editors and owner read all of it, whatever their override says.
      db.query("INSERT INTO project_editors VALUES ('denied','u')").run();
      db.query("UPDATE projects SET ownerId='u' WHERE id='own'").run();
      expect(listSearchComments(db, user).map((c) => c.id)).toEqual(["1", "2", "3", "4", "6", "8"]);
      db.query("DELETE FROM project_editors").run();
      db.query("UPDATE projects SET ownerId=NULL").run();
      db.query("UPDATE workspaces SET ownerId='u' WHERE id='w'").run();
      expect(listSearchComments(db, user).map((c) => c.id)).toEqual(["1", "2", "3", "4", "6", "8"]);
    } finally { db.close(); }
  });

  test("comment search overflows fail explicitly without buffering the remaining corpus", () => {
    const user = { id: "u", role: "member" } as User;
    let yielded = 0;
    const mockDatabase = (rowCount: number, bodyLength: number) => ({
      query: () => ({ *iterate() {
        for (let i = 0; i < rowCount; i++) {
          yielded++;
          yield { id: String(i), issueId: "1", body: "", bodyLength };
        }
      } }),
    }) as unknown as Database;
    expect(() => listSearchComments(mockDatabase(10, MAX_SEARCH_COMMENT_CHARS + 1), user)).toThrow("Too many comments");
    expect(yielded).toBe(1);
    yielded = 0;
    try {
      listSearchComments(mockDatabase(MAX_SEARCH_COMMENTS + 10, 0), user);
      throw new Error("Expected overflow");
    } catch (error) {
      expect((error as { status: number }).status).toBe(413);
    }
    expect(yielded).toBe(MAX_SEARCH_COMMENTS + 1);
    expect(listSearchComments(mockDatabase(1, MAX_SEARCH_COMMENT_CHARS), user)).toHaveLength(1);
  });

  test("combines filters and retains renamed hidden lane metadata", () => {
    const issues = [issue(1, "Hidden", "", { labels: ["bug"] }), issue(2, "Visible"),
      issue(3, "Unplaced", "", { state: "draft", authorId: "other" })];
    const result = searchIssues(issues, { project: board }, { lane: "in_progress", tag: "bug", creator: "author", state: "open", updatedSince: "2026-01-01T00:00:00.000Z" }, "scope");
    expect(result.total).toBe(1);
    expect(result.issues[0]!.boardLane).toEqual({ value: "in_progress", label: "review", hidden: true });
    expect(searchIssues(issues, { project: board }, { lane: null }, "scope").issues.map((i) => i.id)).toEqual(["3"]);
    expect(searchIssues(issues, {}, { creator: "other", state: "draft" }, "scope").total).toBe(1);
    expect(searchIssues(issues, {}, { updatedSince: "2026-02-01T00:00:00.000Z" }, "scope").total).toBe(0);
  });
});
