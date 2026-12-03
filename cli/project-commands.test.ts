import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { harness } from "./test-harness";

const { state, cli, json, rest, issue } = harness("project-commands");

test("project view and board show the board's lanes with card counts and cards", async () => {
  const a = await issue("# Ship it\n\n#release", { lane: "in_progress" }), b = await issue("# Notes", { lane: "todo" }), c = await issue("# Off board");
  await rest(`/api/issues/${a.id}/vote`, "POST", { delta: 2 });
  const shown = await cli(["project", "view", "website"]);
  expect(shown.code).toBe(0);
  for (const line of [/^Website \(website\)$/m, /^URL:\s+http:\/\/127\.0\.0\.1:\d+\/w\/team\/projects\/website$/m, /^Description:\s+The public website\.$/m,
    /^State:\s+active$/m, /^Access:\s+full; you own it; you manage its board$/m, /^Owner:\s+Richie$/m, /^Editors:\s+none$/m, /^Created:\s+.* by Richie$/m, /^Issues:\s+3 you can see; 2 open on the board outside done$/m,
    /^Pinned:\s+no$/m, /^Default filters:\s+application defaults$/m, /^Board: 3 lanes, 2 cards$/m,
    new RegExp(`^todo \\[todo\\] 1 card; actions: none\\n {2}NUMBER\\s+STATE.*\\n {2}!${b.number}\\s+open\\s+todo\\s+.*Notes$`, "m"),
    new RegExp(`^in-progress \\[in_progress\\] 1 card; actions: none\\n.*\\n {2}!${a.number}\\s+open\\s+in-progress\\s+-\\s+2\\s+0\\s+now\\s+Ship it$`, "m"),
    /^done \[done\] 0 cards; actions: none$/m])
    expect(shown.stdout).toMatch(line);
  expect(shown.stdout).not.toContain("Off board");
  const data = await json(["project", "view", "website"]);
  expect(data.project).toMatchObject({ slug: "website", name: "Website", pinned: false, creator: { name: "Richie" }, url: `${state.host}/w/team/projects/website` });
  expect(data.lanes.map((lane: { value: string; cardCount: number }) => [lane.value, lane.cardCount])).toEqual([["todo", 1], ["in_progress", 1], ["done", 0]]);
  expect(data.lanes[1].cards[0]).toMatchObject({ number: a.number, rank: 2, labels: ["release"], boardLane: { value: "in_progress" }, author: { name: "Richie" } });
  expect(data.board.cards).toHaveLength(2);
  const board = await json(["project", "board", "website", "--lane", "in-progress"]);
  expect(board.lanes.map((lane: { value: string }) => lane.value)).toEqual(["in_progress"]);
  expect((await cli(["project", "board", "website", "-o", "wide"])).stdout).toMatch(new RegExp(`^ {2}!${a.number}\\s+open\\s+website\\s+in-progress\\s+-\\s+2\\s+0\\s+#release`, "m"));
  expect(await cli(["project", "board", "website", "--lane", "nowhere"])).toMatchObject({ code: 2 });
  expect((await cli(["project", "list"])).stdout).toMatch(/^SLUG\s+NAME\s+ACCESS\s+OPEN\s+ISSUES\s+PINNED\s+ARCHIVED\nwebsite\s+Website\s+full\s+2\s+3\s+no\s+no\napi\s+API\s+full\s+0\s+0\s+no\s+no$/);
  expect(c.number).toBe(3);
});

test("project create, edit, archive and restore guard the project's revision", async () => {
  const created = await json(["project", "create", "--name", "Docs", "--slug", "docs", "--description", "Guides"]);
  expect(created.project).toMatchObject({ slug: "docs", name: "Docs", description: "Guides", revision: 1, url: `${state.host}/w/team/projects/docs` });
  const edited = await json(["project", "edit", "docs", "--name", "Docs site", "--revision", "1"]);
  expect(edited.project).toMatchObject({ name: "Docs site", revision: 2 });
  expect(await cli(["project", "edit", "docs", "--name", "Stale", "--revision", "1"])).toMatchObject({ code: 1, error: expect.stringContaining("Project changed since it was read") });
  const file = join(state.directory, "description.md");
  writeFileSync(file, "Long description\n");
  expect((await json(["project", "edit", "docs", "--description-file", file])).project.description).toBe("Long description\n");
  expect((await cli(["project", "archive", "docs"])).stdout).toContain("Archived Docs site (docs). Its issues and board stay readable but read-only");
  expect((await cli(["project", "archive", "docs"])).stdout).toBe("Docs site (docs) is already archived.");
  expect((await cli(["project", "view", "docs"])).stdout).toMatch(/^State:\s+archived .* by Richie \(read-only\)$/m);
  expect(await cli(["issue", "create", "--project", "docs", "--title", "Blocked"])).toMatchObject({ code: 1, error: "HTTP 409: Project is archived" });
  expect((await json(["project", "restore", "docs"])).project.archivedAt).toBeNull();
  expect(await cli(["project", "edit", "docs", "--name", "Mine"], { THREADLINE_TOKEN: state.readKey })).toMatchObject({ code: 4 });
  for (const argv of [["create"], ["create", "--name", "X", "--slug", "Not A Slug"], ["edit", "docs"], ["archive", "nowhere"], ["archive", " "], ["edit", "docs", "--name", "x", "--revision", "first"]])
    expect(await cli(["project", ...argv])).toMatchObject({ code: 2 });
});

test("a project is named by its slug, name or short slug, and a miss lists the candidates", async () => {
  // Without --slug the server generates the slug from the name, with a random suffix.
  const docs = (await rest("/api/projects", "POST", { name: "Docs Site" })).project;
  expect(docs.slug).toMatch(/^docs-site-[0-9a-f]{8}$/);
  for (const reference of [docs.slug, docs.slug.toUpperCase(), "docs-site", "Docs Site", "docs site"])
    expect((await json(["project", "view", reference])).project).toMatchObject({ slug: docs.slug, name: "Docs Site" });
  const created = await json(["issue", "create", "--project", "docs-site", "--lane", "todo", "--title", "Write the guide"]);
  expect(created.issue).toMatchObject({ project: { slug: docs.slug }, boardLane: { value: "todo" } });
  const plain = await json(["issue", "create", "--project", "Docs Site", "--title", "Proofread"]);
  expect(plain.issue.project.slug).toBe(docs.slug);
  expect((await json(["issue", "list", "--project", "docs-site"])).issues.map((item: { number: number }) => item.number)).toEqual([plain.issue.number, created.issue.number]);
  expect((await json(["issue", "edit", String(plain.issue.number), "--project", "WEBSITE"])).issue.project.slug).toBe("website");
  expect((await cli(["stats", "--project", "docs-site"])).stdout).toMatch(new RegExp(`^Statistics for team \\(${docs.slug}\\): `));
  // Commands write to the project the reference names; after a rename both its old short slug and new name work.
  expect((await json(["project", "edit", "docs-site", "--name", "Handbook"])).project).toMatchObject({ slug: docs.slug, name: "Handbook" });
  expect((await json(["project", "lanes", "handbook", "--create", "review"])).project.slug).toBe(docs.slug);
  expect((await json(["project", "sort", "Handbook", "review"])).project.slug).toBe(docs.slug);
  expect((await cli(["project", "pin", "handbook"])).stdout).toBe("Pinned Handbook. Pinned projects: Handbook.");
  expect((await cli(["project", "pin", "Website", "--before", "docs-site"])).stdout).toBe("Pinned Website. Pinned projects: Website, Handbook.");
  expect((await json(["project", "archive", "docs-site"])).project).toMatchObject({ slug: docs.slug, archivedAt: expect.any(String) });
  expect((await json(["project", "restore", "Handbook"])).project).toMatchObject({ slug: docs.slug, archivedAt: null });
  // A name that fits several projects names none of them; their slugs still do.
  const other = (await rest("/api/projects", "POST", { name: "Handbook" })).project;
  for (const argv of [["project", "view", "handbook"], ["issue", "list", "--project", "Handbook"]])
    expect(await cli(argv)).toMatchObject({ code: 2, error: `"${argv.at(-1)}" names 2 projects: ${docs.slug} (Handbook), ${other.slug} (Handbook). Use one's slug.` });
  expect((await json(["project", "view", other.slug])).project.slug).toBe(other.slug);
  // A miss suggests similar projects, and never writes.
  expect(await cli(["issue", "create", "--project", "docs", "--title", "Lost"])).toEqual({ code: 2, stdout: "", stderr: "",
    error: `No project "docs" in workspace team. Did you mean ${docs.slug} (Handbook)? threadline project list shows the projects you can see.` });
  expect(await cli(["stats", "--project", "websites"])).toMatchObject({ code: 2, error: `No project "websites" in workspace team. Did you mean website (Website)? threadline project list shows the projects you can see.` });
  expect(await cli(["project", "pin", "nowhere"])).toMatchObject({ code: 2, error: "No project \"nowhere\" in workspace team. threadline project list shows the projects you can see." });
  expect((await json(["issue", "list", "--state", "all"])).issues).toHaveLength(2);
});

test("project lanes, triggers, filters and sort set up the board like Manage lanes", async () => {
  const a = await issue("# A", { lane: "done" }), b = await issue("# B", { lane: "in_progress" }), c = await issue("# C", { lane: "in_progress" });
  await rest(`/api/issues/${c.id}/vote`, "POST", { delta: 5 });
  const lanes = await json(["project", "lanes", "website", "--create", "review", "--move", "review=2", "--rename", "todo=backlog", "--hide", "done"]);
  expect(lanes.operations.map((item: { op: string }) => item.op)).toEqual(["create", "move", "rename", "hide"]);
  expect(lanes.lanes.map((lane: { label: string; hidden: boolean; cardCount: number }) => [lane.label, lane.hidden, lane.cardCount]))
    .toEqual([["backlog", false, 0], ["review", false, 0], ["in-progress", false, 2], ["done", true, 1]]);
  expect(lanes.board.lanes).toEqual(["todo", lanes.operations[0].lane.value, "in_progress"]);
  // A hidden lane keeps its cards; nothing can be moved into it.
  expect(await cli(["issue", "move", String(b.number), "--lane", "done"])).toMatchObject({ code: 2, error: expect.stringContaining("Lane \"done\" is not on the website board; add it back first.") });
  const actions = join(state.directory, "actions.json");
  writeFileSync(actions, JSON.stringify({ review: [{ type: "addTags", tags: ["needs-review"] }] }));
  const triggers = await cli(["project", "triggers", "website", "--file", actions]);
  expect(triggers.stdout).toMatch(/^review \[custom_[0-9a-f-]+\]: addTags #needs-review \(was: none\)$/m);
  await cli(["issue", "move", String(b.number), "--lane", "review"]);
  expect((await json(["issue", "view", String(b.number)])).issue.labels).toEqual(["needs-review"]);
  writeFileSync(actions, JSON.stringify({ review: [{ type: "moveToProject", lane: "done" }] }));
  expect(await cli(["project", "triggers", "website", "--file", actions])).toMatchObject({ code: 1, error: expect.stringContaining("Project board actions can only move on the current project board") });
  expect((await json(["project", "triggers", "website", "--clear", "review"])).lanes[0]).toMatchObject({ label: "review", actions: [] });
  const shown = await json(["project", "lanes", "website", "--show", "done", "--delete", "review"]);
  expect(shown.lanes.map((lane: { label: string }) => lane.label)).toEqual(["backlog", "in-progress", "done"]);
  // The deleted lane's card moves to the first lane.
  expect(shown.relocated).toEqual([expect.objectContaining({ number: b.number, lane: "todo" })]);
  expect(await cli(["project", "lanes", "website", "--create", "Not Valid"])).toMatchObject({ code: 2 });
  expect(await cli(["project", "lanes", "website", "--create", "blocked"], { THREADLINE_TOKEN: state.aliceKey })).toMatchObject({ code: 4, error: "HTTP 403: Only the project's owner and editors can change its board" });

  const filters = join(state.directory, "filters.json");
  writeFileSync(filters, JSON.stringify([{ field: "labels", value: "bug" }, { field: "state", value: "open" }]));
  const saved = await json(["project", "filters", "website", "--filters-file", filters]);
  expect(saved.defaultFilters.conditions.map((condition: { field: string; value: string }) => [condition.field, condition.value])).toEqual([["labels", "label:bug"], ["state", "open"]]);
  expect((await cli(["project", "view", "website"])).stdout).toMatch(/^Default filters:\s+labels is label:bug AND state is open$/m);
  writeFileSync(filters, JSON.stringify([{ field: "project", value: "api" }]));
  expect(await cli(["project", "filters", "website", "--filters-file", filters])).toMatchObject({ code: 2 });
  expect((await json(["project", "filters", "website", "--clear"])).defaultFilters).toBeNull();

  const sorted = await cli(["project", "sort", "website", "in-progress"]);
  expect(sorted.stdout).toMatch(new RegExp(`^Sorted in-progress on the Website board by rank, highest first\\.\\nNUMBER.*\\n!${c.number}\\s+open\\s+in-progress\\s+-\\s+5`));
  expect(a.number).toBe(1);
});

test("project pin and unpin keep your own pinned order", async () => {
  expect((await cli(["project", "pin", "website"])).stdout).toBe("Pinned Website. Pinned projects: Website.");
  expect((await cli(["project", "pin", "api", "--before", "website"])).stdout).toBe("Pinned API. Pinned projects: API, Website.");
  expect((await json(["project", "list"])).projects.map((project: { slug: string; pinned: boolean }) => [project.slug, project.pinned])).toEqual([["website", true], ["api", true]]);
  expect((await json(["project", "unpin", "api"])).pinnedProjectIds).toHaveLength(1);
  expect((await json(["project", "list"], { THREADLINE_TOKEN: state.aliceKey })).projects.every((project: { pinned: boolean }) => !project.pinned)).toBe(true);
  expect(await cli(["project", "pin", "nowhere"])).toMatchObject({ code: 2 });
});
