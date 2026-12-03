import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { harness, type Issue } from "./test-harness";
import { version } from "./package.json";

// The issue page's scenario from !688: a release issue in Website on the in-progress lane
// with a deadline, rank, tags, a mention, two prerequisites and two comments.
const { state, cli, json, rest, issue, current } = harness("issue-commands");
// Due in 20 days, so relative times read "in 20 days" and "20d left".
const due = new Date(Math.floor((Date.now() + 20 * 86_400_000 + 3_600_000) / 60_000) * 60_000).toISOString();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");
async function scenario() {
  const notes = await issue("# Write release notes", { lane: "done" });
  await rest(`/api/issues/${notes.id}/close`, "POST", { reason: "completed" });
  const login = await issue("# Fix login redirect\n\n#bug", { lane: "todo" }, "website", state.aliceKey);
  const release = await issue(`# Ship the 1.0 release\n\nCut the branch and publish the packages. #release #website\n\nDepends on !${notes.number} and !${login.number}\n\n[@Alice](mention:${state.alice}) please review the checklist.`, { lane: "in_progress" });
  await rest(`/api/issues/${release.id}/deadline`, "PATCH", { deadlineAt: due, expectedUpdatedAt: (await current(release)).updatedAt });
  await rest(`/api/issues/${release.id}/vote`, "POST", { delta: 3 });
  await rest(`/api/issues/${release.id}/comments`, "POST", { body: "Cut the branch tomorrow morning." });
  await rest(`/api/issues/${release.id}/comments`, "POST", { body: "Release notes are merged. Waiting on the login fix." }, state.aliceKey);
  const duplicate = await issue("# Release 1.0", {}, "website", state.aliceKey);
  await rest(`/api/issues/${duplicate.id}/close`, "POST", { reason: "duplicate", duplicateOfId: release.id });
  return { notes, login, release, duplicate };
}

test("issue view shows the issue page's overview, body, discussion and recent activity", async () => {
  const { notes, login, release, duplicate } = await scenario();
  const shown = await cli(["issue", "view", String(release.number)]);
  expect(shown.code).toBe(0);
  for (const line of [/^!3 Ship the 1.0 release$/m, /^State:\s+open$/m, /^Project:\s+Website \(website\)$/m, /^Lane:\s+in-progress$/m,
    /^Deadline:\s+\d{4}-\d\d-\d\d \d\d:\d\d \S+ \(in 20 days\)$/m, /^Rank:\s+3$/m, /^Tags:\s+#release #website$/m, /^Mentions:\s+@Alice$/m,
    /^Created:\s+\S+ \S+ \S+ by Richie \(updated just now, /m, /^Access:\s+you can edit it$/m,
    /^Depends on:\s+1 of 2 closed\n\s+!1\s+closed\s+Write release notes\n\s+!2\s+open\s+Fix login redirect$/m, /^Blocks:\s+none$/m,
    /^Referenced in:\s+!4\s+closed\s+Release 1.0 \(marks this as its duplicate\)$/m, /^Comments:\s+2$/m,
    /^@Alice please review the checklist\.$/m, /^Discussion \(2\)$/m, /^ {2}Richie, .* \[comment [0-9a-f-]{36}\]\n {4}Cut the branch tomorrow morning\.$/m,
    /^ {2}Alice, /m, /^Recent activity \(latest 4 of 4\)$/m, /Richie set the deadline to \d{4}-\d\d-\d\d /, /Richie created it$/m])
    expect(shown.stdout).toMatch(line);
  // The title heading is shown once, not repeated by the body.
  expect(shown.stdout).not.toContain("# Ship the 1.0 release");
  expect(shown.stdout).not.toContain("mention:");
  expect((await cli(["issue", "view", String(duplicate.number)])).stdout).toMatch(/^State:\s+closed as a duplicate of !3 Ship the 1.0 release by Richie on .* \(just now\)$/m);

  const data = await json(["issue", "view", `${state.host}/w/team/issues/${release.number}`]);
  expect(data.issue).toMatchObject({
    number: release.number, title: "Ship the 1.0 release", state: "open", rank: 3, commentCount: 2, canEdit: true, url: `${state.host}/w/team/issues/${release.number}`,
    author: { id: state.richie, name: "Richie" }, taggedUsers: [{ id: state.alice, name: "Alice" }],
    project: { slug: "website", name: "Website", url: `${state.host}/w/team/projects/website`, archived: false },
    boardLane: { value: "in_progress", label: "in-progress", hidden: false },
    dependencies: [{ number: notes.number, state: "closed" }, { number: login.number, state: "open" }], dependents: [],
    references: [{ number: duplicate.number, duplicate: true }], deadline: { at: due, inherited: false },
    deadlineConstraints: { min: null, max: null },
  });
  // Every REST field keeps working next to the names.
  expect(data.issue).toMatchObject({ authorId: state.richie, taggedUserIds: [state.alice], labels: ["release", "website"], projectId: expect.any(String) });
  expect(data.comments.map((comment: { author: { name: string } }) => comment.author.name)).toEqual(["Richie", "Alice"]);
  expect(data.history[0]).toMatchObject({ action: "commented", actor: { id: state.alice, name: "Alice" } });
  const closed = (await json(["issue", "view", String(duplicate.number)])).issue;
  expect(closed).toMatchObject({ closeReason: "duplicate", closedBy: { name: "Richie" }, duplicateOf: { number: release.number, title: "Ship the 1.0 release" } });
  // Prerequisites inherit the deadline of the issue that depends on them.
  expect((await json(["issue", "view", String(login.number)])).issue.deadline).toMatchObject({ inherited: true, source: { number: release.number } });
  expect((await cli(["issue", "view", String(login.number)])).stdout).toMatch(/^Deadline:\s+.*, inherited from !3 Ship the 1.0 release$/m);
});

test("issue list shows status columns, filters by lane, people, time and comments, and pages", async () => {
  const { release, login } = await scenario();
  const long = await issue(`# ${"A very long title that keeps going ".repeat(6).trim()}`, { lane: "todo" }, "api", state.aliceKey);
  const rows = await cli(["issue", "list", "--state", "all"]);
  expect(rows.stdout.split("\n")[0]).toMatch(/^NUMBER\s+STATE\s+LANE\s+DEADLINE\s+RANK\s+COMMENTS\s+UPDATED\s+TITLE$/);
  expect(rows.stdout).toMatch(new RegExp(`^!${release.number}\\s+open\\s+in-progress\\s+20d left\\s+3\\s+2\\s+now\\s+Ship the 1.0 release$`, "m"));
  expect(rows.stdout).toMatch(/^!4\s+duplicate\s+-\s+-\s+0\s+0\s+now\s+Release 1.0$/m);
  expect(rows.stdout).toContain(long.title);
  // Titles are cut at the terminal width, keeping every row on one line.
  const narrow = await cli(["issue", "list", "--state", "all"], { COLUMNS: "100" });
  expect(narrow.stdout.split("\n").every((line) => [...line].length <= 100)).toBe(true);
  expect(narrow.stdout).toMatch(/^!5 .* A very long title that keeps goi…$/m);
  const wide = await cli(["issue", "list", "-o", "wide", "--no-headers", "--lane", "in-progress"]);
  expect(wide.stdout).toMatch(new RegExp(`^!${release.number}\\s+open\\s+website\\s+in-progress\\s+20d left\\s+3\\s+2\\s+#release #website\\s+@Alice\\s+Richie\\s+\\d{4}-\\d\\d-\\d\\d\\s+now\\s+-\\s+Ship the 1.0 release$`));
  const numbers = async (argv: string[]) => (await json(["issue", "list", ...argv])).issues.map((item: { number: number }) => item.number);
  expect(await numbers(["--lane", "in_progress"])).toEqual([release.number]);
  expect(await numbers(["--lane", "todo", "--project", "website"])).toEqual([login.number]);
  expect(await numbers(["--lane", "none", "--state", "all"])).toEqual([4]);
  expect(await numbers(["--creator", "alice@example.test"])).toEqual([long.number, login.number]);
  expect(await numbers(["--mentions", "Alice"])).toEqual([release.number]);
  expect(await numbers(["--search", "waiting on the login", "--search-in", "comments"])).toEqual([release.number]);
  expect(await numbers(["--search", "waiting on the login"])).toEqual([]);
  expect(await numbers(["--search", "publish the packages", "--search-in", "all"])).toEqual([release.number]);
  expect(await numbers(["--sort", "rank"])).toEqual([release.number, long.number, login.number]);
  expect(await numbers(["--updated-since", new Date(Date.now() + 60_000).toISOString()])).toEqual([]);
  const page = await json(["issue", "list", "--state", "all", "--limit", "2", "--offset", "1"]);
  expect(page).toMatchObject({ total: 5, offset: 1, limit: 2, nextOffset: 3 });
  expect(page.issues.map((item: { number: number }) => item.number)).toEqual([4, 3]);
  expect((await cli(["issue", "list", "--state", "all", "--limit", "2"])).stdout).toContain("Showing 1-2 of 5. More: --offset 2");
  // The issue objects carry project, lane and dependencies, so jq needs no second command.
  const listed = (await json(["issue", "list"])).issues.find((item: { number: number }) => item.number === release.number);
  expect(listed).toMatchObject({ boardLane: { label: "in-progress" }, project: { slug: "website" }, dependencies: [{ number: 1 }, { number: 2 }], commentCount: 2, author: { name: "Richie" } });
  expect(await cli(["issue", "list", "--lane", "nowhere"])).toMatchObject({ code: 2, error: expect.stringContaining("No project board has a lane") });
  expect(await cli(["issue", "list", "--creator", "Nobody"])).toMatchObject({ code: 2, error: expect.stringContaining("No workspace member") });
});

test("issue create places an issue on a lane with a deadline and never invites a duplicate", async () => {
  const created = await json(["issue", "create", "--project", "website", "--lane", "in-progress", "--deadline", "2099-12-05T12:00:00Z", "--body", "# Publish the changelog"]);
  expect(created.issue).toMatchObject({ title: "Publish the changelog", boardLane: { value: "in_progress", label: "in-progress" }, deadlineAt: "2099-12-05T12:00:00.000Z", project: { slug: "website" } });
  expect(created.board.cards).toContainEqual({ issueId: created.issue.id, lane: "in_progress" });
  const local = await json(["issue", "create", "--project", "website", "--deadline", "2099-01-02T03:04", "--title", "Local time"]);
  expect(local.issue.deadlineAt).toBe(new Date(2099, 0, 2, 3, 4).toISOString());
  const text = await cli(["issue", "create", "--project", "website", "--lane", "todo", "--body", "# Plain"]);
  expect(text.stdout).toMatch(/^Created !\d+ Plain \[open, Website, todo\]\nhttp:\/\/127\.0\.0\.1:\d+\/w\/team\/issues\/\d+$/);
  const before = (await rest("/api/issues")).issues.length;
  expect(await cli(["issue", "create", "--project", "website", "--lane", "nowhere", "--body", "# No"])).toMatchObject({ code: 2, error: expect.stringContaining("Lanes of website: todo, in-progress [in_progress], done.") });
  expect(await cli(["issue", "create", "--lane", "todo", "--body", "# No"])).toMatchObject({ code: 2 });
  expect(await cli(["issue", "create", "--project", "website", "--deadline", "tomorrow", "--body", "# No"])).toMatchObject({ code: 2 });
  expect((await rest("/api/issues")).issues.length).toBe(before);
  // An existing issue that depends on the next number bounds its deadline.
  const parent = await issue(`# Parent\n\nDepends on !${before + 2}`);
  await rest(`/api/issues/${parent.id}/deadline`, "PATCH", { deadlineAt: "2099-06-01T00:00:00Z", expectedUpdatedAt: (await current(parent)).updatedAt });
  const late = await cli(["issue", "create", "--project", "website", "--deadline", "2099-07-01T00:00:00Z", "--body", "# Too late"]);
  expect(late.code).toBe(1);
  expect(late.stdout).toMatch(new RegExp(`^Created !${before + 2} Too late`));
  expect(late.error).toContain(`but setting its deadline failed: HTTP 409: Deadline conflicts with the dependency schedule`);
  expect(late.error).toContain(`threadline issue edit ${before + 2} --deadline 2099-07-01T00:00:00Z; do not create the issue again`);
  expect((await rest("/api/issues")).issues.length).toBe(before + 2);
  const window = await cli(["issue", "view", String(before + 2)]);
  expect(window.stdout).toMatch(/^Deadline:\s+2099-06-01 .*inherited from !\d+ Parent\n\s+no later than 2099-06-01 .* \(deadline of !\d+ Parent\)$/m);
});

test("issue edit sets and clears deadlines and projects with stale-write guards", async () => {
  const target = await issue("# Target", { lane: "todo" });
  const moved = await json(["issue", "edit", String(target.number), "--no-project", "--deadline", "2099-03-01T10:00:00+01:00"]);
  expect(moved.issue).toMatchObject({ projectId: null, project: null, boardLane: null, deadlineAt: "2099-03-01T09:00:00.000Z" });
  const back = await json(["issue", "edit", String(target.number), "--project", "api", "--deadline", "none"]);
  expect(back.issue).toMatchObject({ project: { slug: "api" }, deadlineAt: null, deadline: null });
  expect(await cli(["issue", "edit", String(target.number), "--title", "Stale", "--expected-updated-at", "2020-01-01T00:00:00.000Z"]))
    .toMatchObject({ code: 1, error: expect.stringContaining("Issue changed since it was read") });
  const fresh = await json(["issue", "edit", String(target.number), "--title", "Fresh", "--expected-updated-at", back.issue.updatedAt]);
  expect(fresh.issue.title).toBe("Fresh");
  for (const argv of [["--project", "api", "--no-project"], ["--deadline", "soon"], [], ["--expected-updated-at", "yesterday", "--title", "x"]])
    expect(await cli(["issue", "edit", String(target.number), ...argv])).toMatchObject({ code: 2 });
});

test("close reasons, publish, reopen and votes report every issue", async () => {
  const [a, b, c] = [await issue("# A"), await issue("# B"), await issue("# C")];
  const draft = await issue("# Draft", { state: "draft" });
  const notPlanned = await json(["issue", "close", String(a.number), "--reason", "not-planned", "--comment", "Superseded by the new flow."]);
  expect(notPlanned.issue).toMatchObject({ state: "closed", closeReason: "not_planned", closedBy: { name: "Richie" } });
  expect(notPlanned.comment).toMatchObject({ body: "Superseded by the new flow.", author: { name: "Richie" } });
  const duplicates = await cli(["issue", "close", String(b.number), String(c.number), "--duplicate-of", String(a.number)]);
  expect(duplicates.stdout).toBe(`Closed !${b.number} B as a duplicate of !${a.number}.\nClosed !${c.number} C as a duplicate of !${a.number}.`);
  expect((await json(["issue", "view", String(c.number)])).issue).toMatchObject({ closeReason: "duplicate", duplicateOf: { number: a.number } });
  // Already closed: reported, while the others still close.
  await rest(`/api/issues/${b.id}`, "PATCH", { state: "open" });
  const partial = await cli(["issue", "close", String(a.number), String(b.number), "--reason", "completed"]);
  expect(partial).toMatchObject({ code: 1, stdout: `Closed !${b.number} B.\n${state.host}/w/team/issues/${b.number}`, error: `Closed 1 of 2 issues. Failed: !${a.number}: HTTP 409: Issue is already closed` });
  expect((await json(["issue", "reopen", String(a.number), String(b.number)])).issues.map((item: { state: string }) => item.state)).toEqual(["open", "open"]);
  expect(await cli(["issue", "publish", String(a.number)])).toMatchObject({ code: 1, error: `!${a.number} is already published.` });
  expect((await cli(["issue", "publish", String(draft.number)])).stdout).toMatch(new RegExp(`^Published !${draft.number} Draft \\[open, Website\\]`));
  expect((await cli(["issue", "vote", String(a.number), "--count", "3"])).stdout).toBe(`Added 3 upvotes to !${a.number} A: rank 3.`);
  expect((await json(["issue", "vote", String(a.number), String(b.number), "--down"])).issues.map((item: { rank: number }) => item.rank)).toEqual([2, -1]);
  for (const argv of [["close", "1", "--reason", "later"], ["close", "1", "--reason", "duplicate"], ["close", "1", "--duplicate-of", "2", "--reason", "completed"],
    ["vote", "1", "--count", "101"], ["publish", "1", "2"]])
    expect(await cli(["issue", ...argv])).toMatchObject({ code: 2 });
});

test("move, tag, mention and depend change several issues with the bulk endpoints", async () => {
  const [a, b, c] = [await issue("# A", { lane: "todo" }), await issue("# B", { lane: "todo" }), await issue("# C")];
  const other = await issue("# Other", {}, "api");
  // Each lane's cards in board order, by lane.
  const lanes = async (project = "website") => {
    const cards: { issueId: string; lane: string }[] = (await rest(`/api/projects/${project}/board`)).board.cards;
    return ["todo", "in_progress", "done"].flatMap((lane) => cards.filter((card) => card.lane === lane).map((card) => [card.issueId, card.lane]));
  };
  const moved = await cli(["issue", "move", String(a.number), String(c.number), String(other.number), "--lane", "in-progress"]);
  expect(moved.stdout.split("\n")).toEqual([`Moved !${a.number} to in-progress on the Website board (was todo).`, `Moved !${c.number} to in-progress on the Website board (added to the board).`,
    `Moved !${other.number} to in-progress on the API board (added to the board).`]);
  expect(await lanes()).toEqual([[b.id, "todo"], [a.id, "in_progress"], [c.id, "in_progress"]]);
  await cli(["issue", "move", String(c.number), "--lane", "in_progress", "--before", String(a.number)]);
  expect(await lanes()).toEqual([[b.id, "todo"], [c.id, "in_progress"], [a.id, "in_progress"]]);
  await cli(["issue", "move", String(b.number), "--lane", "in-progress", "--top"]);
  expect(await lanes()).toEqual([[b.id, "in_progress"], [c.id, "in_progress"], [a.id, "in_progress"]]);
  const removed = await json(["issue", "move", String(a.number), "--remove"]);
  expect(removed.issues[0].boardLane).toBeNull();
  expect(removed.before[0].boardLane.label).toBe("in-progress");
  expect(await cli(["issue", "move", String(a.number), String(other.number), "--lane", "done", "--top"])).toMatchObject({ code: 2 });
  // A lane name missing on one project's board fails before any project changes.
  expect((await cli(["project", "lanes", "website", "--create", "review"])).code).toBe(0);
  expect(await cli(["issue", "move", String(b.number), String(other.number), "--lane", "review"])).toMatchObject({ code: 2, error: expect.stringContaining("Lanes of api: todo, in-progress [in_progress], done.") });
  expect(await lanes()).toContainEqual([b.id, "in_progress"]);

  const tagged = await json(["issue", "tag", String(a.number), `!${b.number}`, "#release", "qa"]);
  expect(tagged.issues.map((item: { labels: string[] }) => item.labels)).toEqual([["release", "qa"], ["release", "qa"]]);
  expect(await cli(["issue", "tag", "bug"])).toMatchObject({ code: 2 });
  expect(await cli(["issue", "tag", "1", "Not-A-Tag"])).toMatchObject({ code: 2 });
  const mentioned = await json(["issue", "mention", String(a.number), String(b.number), "--user", "Alice", "--user", "me", "--prefix", "Implemented by:"]);
  expect(mentioned.issues[0].taggedUsers.map((person: { name: string }) => person.name).sort()).toEqual(["Alice", "Richie"]);
  expect((await current(a)).body).toContain(`Implemented by: [@Alice](mention:${state.alice}), [@Richie](mention:${state.richie})`);
  expect(await cli(["issue", "mention", String(a.number), "--user", "Bob"])).toMatchObject({ code: 2 });

  const depends = await cli(["issue", "depend", String(a.number), String(b.number), "--on", String(c.number)]);
  expect(depends.stdout).toBe(`!${a.number} now depends on !${c.number}; depends on !${c.number}.\n!${b.number} now depends on !${c.number}; depends on !${c.number}.`);
  expect((await json(["issue", "deps", String(c.number)])).dependents.map((item: { number: number }) => item.number)).toEqual([a.number, b.number]);
  const undepend = await cli(["issue", "undepend", String(a.number), "--on", String(c.number), "--on", String(b.number)]);
  expect(undepend.stdout).toBe(`!${a.number} no longer depends on !${c.number} (did not depend on !${b.number}); depends on nothing.`);
  expect((await cli(["issue", "deps", String(b.number)])).stdout).toMatch(new RegExp(`^Depends on \\(0 of 1 closed\\)\\nNUMBER.*\\n!${c.number}\\s+open`, "m"));
});

test("attach uploads files into the description or a new comment, like the browser editor", async () => {
  const target = await issue("# Screenshots");
  const image = join(state.directory, "dot.png"), notes = join(state.directory, "notes.txt");
  writeFileSync(image, png); writeFileSync(notes, "hello\n");
  const attached = await json(["issue", "attach", String(target.number), image, notes]);
  expect(attached.attachments.map((item: { mime: string; markdown: string }) => [item.mime, item.markdown.replace(/[0-9a-f-]{36}/, "ID")])).toEqual([
    ["image/png", "![dot.png](/api/uploads/ID/dot.png?workspace=team)"], ["application/octet-stream", "[notes.txt](/api/uploads/ID/notes.txt?workspace=team)"]]);
  expect(attached.issue.body).toBe(`# Screenshots\n\n${attached.attachments.map((item: { markdown: string }) => item.markdown).join("\n")}\n`);
  const shown = await cli(["issue", "view", String(target.number)]);
  expect(shown.stdout).toContain(`![dot.png](${state.host}/api/uploads/`);
  const commented = await json(["issue", "attach", String(target.number), image, "--comment", "--body", "After the fix:"]);
  expect(commented.comment.body).toMatch(/^After the fix:\n\n!\[dot\.png\]\(\/api\/uploads\/[0-9a-f-]{36}\/dot\.png\?workspace=team\)$/);
  const file = await (await state.app.request(attached.attachments[0].url.replace("?workspace=team", "") + "?workspace=team", { headers: { Authorization: `Bearer ${state.richieKey}` } })).arrayBuffer();
  expect(Buffer.from(file).equals(png)).toBe(true);
  expect(await cli(["issue", "attach", String(target.number), join(state.directory, "missing.png")])).toMatchObject({ code: 2 });
  expect(await cli(["issue", "attach", String(target.number), image, "--body", "x"])).toMatchObject({ code: 2 });
  expect(await cli(["issue", "attach", String(target.number), image], { THREADLINE_TOKEN: state.readKey })).toMatchObject({ code: 4 });
});

test("comment edit and delete use the comment's stale-write guard and need --yes to delete", async () => {
  const target = await issue("# Discussed");
  const { comment } = await json(["issue", "comment", String(target.number), "--body", "First draft"]);
  expect(comment.author).toEqual({ id: state.richie, name: "Richie" });
  expect(await cli(["comment", "edit", comment.id, "--body", "Edited", "--expected-updated-at", "2020-01-01T00:00:00.000Z"]))
    .toMatchObject({ code: 1, error: expect.stringContaining("Comment changed since it was read") });
  const edited = await json(["comment", "edit", comment.id, "--body", "Edited", "--expected-updated-at", comment.updatedAt]);
  expect(edited).toMatchObject({ comment: { id: comment.id, body: "Edited", author: { name: "Richie" } }, issue: { number: target.number, commentCount: 1 } });
  expect(await cli(["comment", "edit", comment.id, "--body", "By Alice"], { THREADLINE_TOKEN: state.aliceKey })).toMatchObject({ code: 4 });
  expect(await cli(["comment", "delete", comment.id])).toMatchObject({ code: 2, error: expect.stringContaining("Pass --yes") });
  expect(await cli(["comment", "delete", "not-a-comment", "--yes"])).toMatchObject({ code: 2 });
  expect((await cli(["comment", "delete", comment.id, "--yes"])).stdout).toBe(`Deleted comment ${comment.id} from !${target.number}.\n${state.host}/w/team/issues/${target.number}`);
  expect((await json(["issue", "view", String(target.number)])).issue.commentCount).toBe(0);
});

test("history, backlinks and bulk delete", async () => {
  const { release, duplicate } = await scenario();
  const history = await cli(["issue", "history", String(release.number), "--limit", "2"]);
  expect(history.stdout).toMatch(/^History of !3 Ship the 1.0 release, newest first\n.* Alice commented\n.* Richie commented\nMore: --before \d+$/);
  const page = await json(["issue", "history", String(release.number), "--limit", "2"]);
  const older = await json(["issue", "history", String(release.number), "--before", String(page.nextBefore)]);
  expect(older.history.at(-1)).toMatchObject({ action: "created", actor: { name: "Richie" } });
  expect((await cli(["issue", "backlinks", String(release.number)])).stdout).toMatch(/^!4\s+duplicate\s+.*\s+yes\s+Release 1.0$/m);
  const extra: Issue = await issue("# Extra");
  expect(await cli(["issue", "delete", String(extra.number), String(duplicate.number), "--yes"], { THREADLINE_TOKEN: state.aliceKey })).toMatchObject({ code: 4 });
  const deleted = await json(["issue", "delete", String(extra.number), String(duplicate.number), "--yes"]);
  expect(deleted.deleted.map((item: { number: number }) => item.number)).toEqual([extra.number, duplicate.number]);
  expect(await cli(["issue", "delete", "1", "2", "--yes", "--expected-updated-at", new Date().toISOString()])).toMatchObject({ code: 2 });
});

test("output options and help: -o json|wide, --no-headers and per-noun help", async () => {
  const target = await issue("# Shown", { lane: "todo" });
  expect(JSON.parse((await cli(["issue", "list", "-ojson"])).stdout).issues[0].number).toBe(target.number);
  expect(JSON.parse((await cli(["issue", "view", String(target.number), "--output=json"])).stdout).issue.boardLane.value).toBe("todo");
  expect((await cli(["issue", "list", "--output", "wide"])).stdout.split("\n")[0]).toMatch(/^NUMBER\s+STATE\s+PROJECT\s+LANE\s+.*\s+LINKS\s+TITLE$/);
  expect((await cli(["issue", "list", "--no-headers"])).stdout).toMatch(new RegExp(`^!${target.number}\\s+open\\s+todo`));
  expect(await cli(["issue", "view", String(target.number), "-o", "wide"])).toMatchObject({ code: 2, error: "-o wide applies to list output, not issue view." });
  expect(await cli(["issue", "list", "-o", "yaml"])).toMatchObject({ code: 2 });
  expect(await cli(["issue", "view", String(target.number), "--no-headers"])).toMatchObject({ code: 2, error: "Unsupported option: --no-headers" });
  const help = (await cli(["issue", "--help"])).stdout;
  expect(help).toContain("issue move ISSUE... (--lane LANE [--before ISSUE | --top] | --remove)");
  expect(help).toContain("comment edit COMMENT");
  expect(help).not.toContain("board sync");
  expect((await cli(["project", "lanes", "--help"])).stdout).toContain("project triggers PROJECT");
  expect((await cli(["status", "--help"])).stdout).toContain("notification wait");
  const all = (await cli(["--help"])).stdout;
  for (const command of ["auth login", "project pin", "issue attach", "notification read", "stats", "canvas place", "board sort", "run-mcp-tool"]) expect(all).toContain(command);
  expect(all.split("\n")[0]).toBe(`threadline ${version} — non-interactive issue tracking`);
  // No request and no host are needed to tell which CLI runs.
  expect(await cli(["--version"], { THREADLINE_HOST: undefined, THREADLINE_TOKEN: undefined })).toEqual({ code: 0, stdout: `threadline ${version}`, stderr: "", error: "" });
  expect(await cli(["issue", "frobnicate"])).toMatchObject({ code: 2, error: "Unknown command. Run threadline --help." });
});

test("issue targets are issue numbers, also where the internal IDs differ (CLI 0.1.x read them as IDs)", async () => {
  // Issues of another workspace take the first internal IDs, so team's !1 has ID 4 and !4 has ID 7.
  state.app.db.query("INSERT INTO workspaces(id,slug,name,visibility,createdAt) VALUES ('second','second','Second','hidden','2026-01-01T00:00:00.000Z')").run();
  state.app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'admin','full')").run(state.richie);
  for (const title of ["A", "B", "C"]) {
    const response = await state.app.request("/api/issues", { method: "POST", body: JSON.stringify({ body: `# Elsewhere ${title}` }),
      headers: { Authorization: `Bearer ${state.richieKey}`, "Content-Type": "application/json", "X-Workspace-Slug": "second" } });
    expect(response.status).toBe(200);
  }
  const team: Issue[] = [];
  for (const title of ["One", "Two", "Three", "Four", "Five"]) team.push(await issue(`# ${title}`));
  const [one, , , four] = team as [Issue, Issue, Issue, Issue];
  expect([one.number, one.id, four.number, four.id]).toEqual([1, "4", 4, "7"]);
  for (const target of ["4", "!4", `${state.host}/w/team/issues/4`])
    expect((await json(["issue", "view", target])).issue).toMatchObject({ id: "7", number: 4, title: "Four", url: `${state.host}/w/team/issues/4` });
  expect((await cli(["issue", "view", "!4"])).stdout).toMatch(/^!4 Four\nURL:\s+http:\/\/127\.0\.0\.1:\d+\/w\/team\/issues\/4\n/);
  // Writes change the issue with that number, never the one with that internal ID.
  expect((await cli(["issue", "comment", "4", "--body", "Checked"])).stdout).toBe(`Comment added to !4.\n${state.host}/w/team/issues/4`);
  expect((await json(["issue", "edit", "!4", "--title", "Four, edited"])).issue).toMatchObject({ id: "7", number: 4, title: "Four, edited" });
  expect((await json(["issue", "close", "4"])).issue).toMatchObject({ id: "7", number: 4, state: "closed" });
  expect(await current(four)).toMatchObject({ title: "Four, edited", state: "closed", commentCount: 1 });
  expect(await current(one)).toMatchObject({ title: "One", state: "open", commentCount: 0 });
  expect((await json(["issue", "reopen", "!4"])).issue).toMatchObject({ id: "7", number: 4, state: "open" });
  // Several targets resolve through the list, by number too.
  expect((await json(["issue", "tag", "1", "4", "checked"])).issues.map((item: Issue) => [item.number, item.id]).sort()).toEqual([[1, "4"], [4, "7"]]);
  expect(await cli(["issue", "view", "6"])).toMatchObject({ code: 1, error: "HTTP 404: Issue not found" });
});
