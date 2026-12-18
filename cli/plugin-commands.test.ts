import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { githubPlugin } from "../server/plugins/github";
import { gitmcpPlugin } from "../server/plugins/gitmcp";
import { r5dPlugin } from "../server/plugins/r5d";
import type { User } from "../shared/types";
import { runProgram } from "./core";
import { harness } from "./test-harness";

// Local-only end-to-end coverage of plugin commands: the real CLI against a temporary server
// with the real plugin definitions, without their network checks, feed task and hooks.
const { state, cli: run, json: runJson, rest, issue } = harness("plugin-commands", {
  pluginDefinitions: [{ ...r5dPlugin, check: undefined, task: undefined }, { ...githubPlugin, check: undefined, task: undefined, hook: undefined },
    { ...gitmcpPlugin, check: undefined, task: undefined, hook: undefined }],
  r5dShareWaitMs: 50,
});
// These tests must never run the real otti, or r5dctl as older shells call it, which would change
// the Octomerge session running them: PATH never holds a directory with either, and fakes record
// their calls instead. PATH holds the fake r5dctl; tests that want otti put its directory first.
const withoutOctomerge = (process.env.PATH ?? "").split(delimiter).filter((dir) => dir && !["otti", "r5dctl"].some((name) => existsSync(join(dir, name)))).join(delimiter);
const FAKE = `#!/bin/sh
for argument in "$(basename "$0")" "$@"; do printf '%s\\037' "$argument"; done >> "$FAKE_LOG"
printf '\\n' >> "$FAKE_LOG"
if [ -n "$FAKE_FAIL" ]; then printf '%s\\n' "$FAKE_FAIL" >&2; exit 3; fi
printf 'ok\\n'
`;
let fake: string, log: string;
// An agent's shell names Octomerge's variables OTTI_*; tests of shells from before the rename set
// R5D_* instead. The variables of the session running the tests never reach the CLI.
const defaults = () => ({ PATH: `${join(fake, "bin")}${delimiter}${withoutOctomerge}`, OTTI_SESSION_ID: "agent", OTTI_BASE_URL: undefined,
  R5D_SESSION_ID: undefined, R5D_BASE_URL: undefined, FAKE_LOG: log, FAKE_FAIL: undefined, GIT_CEILING_DIRECTORIES: tmpdir() });
beforeAll(() => {
  fake = mkdtempSync(join(tmpdir(), "threadline-cli-fake-r5dctl-"));
  log = join(fake, "calls.log");
  mkdirSync(join(fake, "bin"));
  writeFileSync(join(fake, "bin", "r5dctl"), FAKE, { mode: 0o755 });
  mkdirSync(join(fake, "otti"));
  writeFileSync(join(fake, "otti", "otti"), FAKE, { mode: 0o755 });
  for (const [key, value] of Object.entries(defaults())) if (value === undefined) delete process.env[key]; else process.env[key] = value;
});
afterAll(() => rmSync(fake, { recursive: true, force: true }));
beforeEach(() => rmSync(log, { force: true }));
type Env = Record<string, string | undefined>;
const cli = (argv: string[], env: Env = {}) => run(argv, { ...defaults(), ...env });
const json = (argv: string[], env: Env = {}) => runJson(argv, { ...defaults(), ...env });
/** The fakes' calls, each as the command that ran (otti or r5dctl) followed by its arguments. */
const runs = () => existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => line.split("\x1f").slice(0, -1)) : [];
/** The fakes' calls, each as its argument list. */
const calls = () => runs().map((call) => call.slice(1));

const timestamp = "2026-01-01T00:00:00.000Z";
const team = "https://r5d.example/t/acme";
const account = () => state.app.db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(state.richie) as User;
const projectId = async (slug: string): Promise<string> => (await rest(`/api/projects/${slug}`)).project.id;
const session = (id: string, name: string) => ({ id, name, branchName: "main", parentSessionId: null, status: "running", statusVersion: 1, launch: null, workItems: [],
  links: { session: `${team}/s/${id}`, branch: `${team}/github.com/acme/website/tree/main` } });
/** The r5d plugin of workspace team, following team acme, whose feed shares sessions agent and other. */
async function enableR5d(projects: { projectId: string; remote: string; defaultBranch: string }[] = []) {
  await state.app.plugins.update("default", "r5d", { enabled: true, values: { baseUrl: "https://r5d.example", team: "acme", apiKey: "r5d_team_fixture", launchPrompt: "", projects } }, account());
  state.app.db.query("INSERT INTO workspace_plugin_state VALUES ('default','r5d','feed',?)")
    .run(JSON.stringify({ cursor: "1", seen: [], reviews: {}, sessions: { agent: session("agent", "Agent on main"), other: session("other", "Other agent") } }));
}
async function enableGithub(projects: { projectId: string; repository: string }[]) {
  await state.app.plugins.update("default", "github", { enabled: true, values: { token: "github-fixture-token", projects } }, account());
}
async function enableGitMcp(projects: { projectId: string; repository: string }[]) {
  await state.app.plugins.update("default", "gitmcp", { enabled: true, values: { baseUrl: "https://git.example.com", token: "gmp_fixture", projects } }, account());
}
/** A git checkout with these remotes, in this test's directory. */
async function checkout(remotes: Record<string, string>) {
  const directory = join(state.directory, "checkout");
  mkdirSync(directory);
  const git = async (args: string[]) => expect((await runProgram("git", args, { cwd: directory }))?.code).toBe(0);
  await git(["init", "-q"]);
  for (const [name, url] of Object.entries(remotes)) await git(["remote", "add", name, url]);
  return directory;
}
async function inside<T>(directory: string, action: () => Promise<T>): Promise<T> {
  const previous = process.cwd();
  process.chdir(directory);
  try { return await action(); } finally { process.chdir(previous); }
}
const canonical = (number: number) => `http://localhost:3000/w/team/issues/${number}`;

test("plugin list shows which plugins are enabled in the selected workspace, and a disabled plugin's command says so", async () => {
  const listed = await json(["plugin", "list"]);
  expect(listed.workspace).toBe("team");
  // Plugins keep their IDs; r5d's plugin is named after the product people know: Octomerge.
  expect(listed.plugins.map((plugin: { id: string; name: string; enabled: boolean }) => [plugin.id, plugin.name, plugin.enabled])).toEqual([["github", "GitHub", false], ["gitmcp", "git-mcp", false], ["r5d", "Octomerge", false]]);
  expect(listed.plugins[2].description).toBe("Implement issues with Octomerge and follow shared team sessions. Sharing is chosen for each launch in Octomerge, not here. Threadline shows status only while the session is shared with this team. Its CLI commands are threadline plugin otti, and its MCP tools otti_links_get, otti_link_add and otti_link_remove.");
  expect(listed.plugins[0].commands).toEqual([
    { name: "project", usage: "threadline plugin github project [REMOTE]", summary: expect.stringContaining("The projects a GitHub repository maps to") },
    { name: "mappings", usage: "threadline plugin github mappings", summary: expect.any(String) },
  ]);
  // The gitmcp plugin's commands are spelled plugin git-mcp, after the product.
  expect(listed.plugins[1].commands.map((command: { usage: string }) => command.usage)).toEqual(["threadline plugin git-mcp project [REMOTE]", "threadline plugin git-mcp mappings"]);
  expect(listed.plugins[2].commands.map((command: { name: string }) => command.name)).toEqual(["link", "unlink", "links", "project", "mappings"]);
  // The r5d plugin's commands are spelled plugin otti, after Octomerge's CLI.
  expect(listed.plugins[2].commands[0]).toEqual({ name: "link", usage: "threadline plugin otti link ISSUE [--session ID | --url URL] [--share] [--no-work-item]",
    summary: "Link an Octomerge session (your own by default) or branch to an issue, and show the issue on your session in Octomerge." });
  const disabled = { code: 1, error: "The Octomerge plugin is not enabled for you in workspace team, so threadline plugin otti links is unavailable there. A workspace administrator enables it, for every member or for selected members, under Workspace settings → Plugins; threadline plugin list shows the plugins enabled for you in a workspace." };
  expect(await cli(["plugin", "otti", "links", "1"])).toMatchObject(disabled);
  expect(await cli(["plugin", "r5d", "links", "1"])).toMatchObject(disabled);
  expect(await cli(["plugin", "github", "project", "acme/website"])).toMatchObject({ code: 1, error: expect.stringMatching(/^The GitHub plugin is not enabled for you in workspace team, so threadline plugin github project/) });
  expect(calls()).toEqual([]);

  await enableR5d();
  const shown = await cli(["plugin", "list"]);
  expect(shown.stdout).toBe([
    "PLUGIN   NAME       ENABLED  COMMANDS",
    "github   GitHub     no       project, mappings",
    "git-mcp  git-mcp    no       project, mappings",
    "otti     Octomerge  yes      link, unlink, links, project, mappings",
    "",
    "ENABLED is for you in workspace team. Run threadline plugin PLUGIN --help for a plugin's commands (plugin gitmcp is plugin git-mcp, plugin r5d is plugin otti).",
  ].join("\n"));
  expect((await cli(["plugin", "list", "--no-headers"])).stdout.split("\n")[0]).toMatch(/^github\s+GitHub\s+no/);
  // A read-only key reads them too; plugins belong to workspaces, so another workspace has none.
  expect((await json(["plugin", "list"], { THREADLINE_TOKEN: state.readKey })).plugins.map((plugin: { enabled: boolean }) => plugin.enabled)).toEqual([false, false, true]);
  state.app.db.query("INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES ('second','other','Other','hidden',?)").run(timestamp);
  state.app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'admin','full')").run(state.richie);
  expect((await json(["plugin", "list", "--workspace", "other"])).plugins.map((plugin: { enabled: boolean }) => plugin.enabled)).toEqual([false, false, false]);
  expect(await cli(["plugin", "otti", "links", "1", "--workspace", "other"])).toMatchObject({ code: 1, error: expect.stringMatching(/^The Octomerge plugin is not enabled for you in workspace other/) });
});

test("a plugin enabled for selected members runs its commands for them only", async () => {
  await enableR5d();
  await state.app.plugins.update("default", "r5d", { enabled: true, values: {}, members: { scope: "selected", userIds: [state.alice] } }, account());
  const target = await issue("# Selected");
  const enabled = async (env: Env = {}) => (await json(["plugin", "list"], env)).plugins.map((plugin: { id: string; enabled: boolean }) => [plugin.id, plugin.enabled]);
  // Richie saved the settings but is not selected; Alice is.
  expect(await enabled()).toEqual([["github", false], ["gitmcp", false], ["r5d", false]]);
  expect(await enabled({ THREADLINE_TOKEN: state.aliceKey })).toEqual([["github", false], ["gitmcp", false], ["r5d", true]]);
  expect(await cli(["plugin", "otti", "links", String(target.number)])).toMatchObject({ code: 1, error: expect.stringMatching(/^The Octomerge plugin is not enabled for you in workspace team, so threadline plugin otti links is unavailable there\. A workspace administrator enables it, for every member or for selected members,/) });
  expect((await json(["plugin", "otti", "links", String(target.number)], { THREADLINE_TOKEN: state.aliceKey })).links).toEqual([]);
  expect(calls()).toEqual([]);
});

test("plugin github project finds the project that the checkout's remotes or a given remote map to", async () => {
  const website = await projectId("website");
  await enableGithub([{ projectId: website, repository: "Acme/Website" }]);
  const directory = await checkout({ origin: "git@github.com:acme/website.git", upstream: "https://github.com/acme/upstream.git" });
  const origin = { name: "origin", url: "git@github.com:acme/website.git", repository: "github.com/acme/website" };
  expect(await inside(directory, () => json(["plugin", "github", "project"]))).toEqual({
    workspace: "team",
    remotes: [origin, { name: "upstream", url: "https://github.com/acme/upstream.git", repository: "github.com/acme/upstream" }],
    projects: [{ id: website, slug: "website", name: "Website", url: `${state.host}/w/team/projects/website`, archived: false, mapping: { repository: "acme/website" }, remote: origin }],
  });
  expect((await inside(directory, () => cli(["plugin", "github", "project"]))).stdout).toBe("PROJECT  REPOSITORY    REMOTE  NAME\nwebsite  acme/website  origin  Website");
  // Every spelling of the repository, and a remote of the checkout by name.
  for (const remote of ["https://github.com/ACME/Website.git", "https://x-access-token:secret@github.com/acme/website", "ssh://git@github.com/acme/website.git", "github.com/acme/website", "acme/website"]) {
    const found = await json(["plugin", "github", "project", remote]);
    expect(found.projects.map((project: { slug: string }) => project.slug)).toEqual(["website"]);
    expect(JSON.stringify(found)).not.toContain("secret");
  }
  expect((await inside(directory, () => json(["plugin", "github", "project", "origin"]))).projects[0].remote).toEqual(origin);
  expect(await inside(directory, () => cli(["plugin", "github", "project", "upstream"]))).toMatchObject({ code: 1, stdout: "",
    error: "No project in workspace team maps to upstream (github.com/acme/upstream). threadline plugin github mappings lists the repository mappings you can read." });
  expect(await cli(["plugin", "github", "project", "acme/unknown"])).toMatchObject({ code: 1, error: expect.stringMatching(/^No project in workspace team maps to github\.com\/acme\/unknown\./) });
  // A GitHub mapping names a repository on GitHub only.
  expect(await cli(["plugin", "github", "project", "https://gitlab.com/acme/website.git"])).toMatchObject({ code: 1 });
  expect(await inside(state.directory, () => cli(["plugin", "github", "project"]))).toMatchObject({ code: 2, error: "Not in a git checkout: run it in one, or pass REMOTE (a remote URL or OWNER/REPO)." });
  expect(await cli(["plugin", "github", "project", "not a remote"])).toMatchObject({ code: 2, error: "\"not a remote\" is not a remote of this checkout, a remote URL or OWNER/REPO." });
  expect((await cli(["plugin", "github", "mappings"])).stdout).toBe("PROJECT  REPOSITORY    NAME\nwebsite  acme/website  Website");
  // Mappings of projects you cannot read never reach you.
  state.app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'none')").run(state.alice, website);
  expect(await json(["plugin", "github", "mappings"], { THREADLINE_TOKEN: state.aliceKey })).toEqual({ workspace: "team", mappings: [] });
  expect(await cli(["plugin", "github", "project", "acme/website"], { THREADLINE_TOKEN: state.aliceKey })).toMatchObject({ code: 1 });
});

test("plugin git-mcp project finds the project that a repository on the plugin's git-mcp server maps to", async () => {
  const website = await projectId("website");
  expect(await cli(["plugin", "git-mcp", "project", "acme/website"])).toMatchObject({ code: 1, error: expect.stringMatching(/^The git-mcp plugin is not enabled for you in workspace team, so threadline plugin git-mcp project/) });
  await enableGitMcp([{ projectId: website, repository: "Acme/Website" }]);
  const directory = await checkout({ origin: "ssh://git@git.example.com:2222/acme/website.git", mirror: "https://github.com/acme/website.git" });
  const origin = { name: "origin", url: "ssh://git@git.example.com:2222/acme/website.git", repository: "git.example.com/acme/website" };
  expect(await inside(directory, () => json(["plugin", "git-mcp", "project"]))).toMatchObject({
    workspace: "team",
    projects: [{ id: website, slug: "website", mapping: { repository: "acme/website" }, remote: origin }],
  });
  expect((await inside(directory, () => cli(["plugin", "git-mcp", "project"]))).stdout).toBe("PROJECT  REPOSITORY    REMOTE  NAME\nwebsite  acme/website  origin  Website");
  // Every spelling of the repository on the server; a typed OWNER/REPO is on the server too, dots and all.
  for (const remote of ["https://git.example.com/ACME/Website.git", "https://bot:gmp_secret@git.example.com/acme/website", "git.example.com/acme/website", "acme/website"]) {
    const found = await json(["plugin", "git-mcp", "project", remote]);
    expect(found.projects.map((project: { slug: string }) => project.slug)).toEqual(["website"]);
    expect(JSON.stringify(found)).not.toContain("secret");
  }
  // The same repository on GitHub is another repository; plugin gitmcp, by the ID, runs the same commands.
  expect(await cli(["plugin", "git-mcp", "project", "https://github.com/acme/website.git"])).toMatchObject({ code: 1,
    error: "No project in workspace team maps to github.com/acme/website. threadline plugin git-mcp mappings lists the repository mappings you can read." });
  expect(await cli(["plugin", "gitmcp", "project", "j.doe/website"])).toMatchObject({ code: 1, error: expect.stringMatching(/^No project in workspace team maps to git\.example\.com\/j\.doe\/website\./) });
  expect((await cli(["plugin", "git-mcp", "mappings"])).stdout).toBe("PROJECT  REPOSITORY    NAME\nwebsite  acme/website  Website");
  expect(await cli(["plugin", "gitmcp", "mappings"])).toEqual(await cli(["plugin", "git-mcp", "mappings"]));
  expect(await json(["plugin", "git-mcp", "mappings"])).toEqual({ workspace: "team", mappings: [{ project: expect.objectContaining({ slug: "website" }), repository: "acme/website" }] });
});

test("plugin otti project and mappings read the Octomerge plugin's project mappings", async () => {
  const [website, api] = [await projectId("website"), await projectId("api")];
  await enableR5d([{ projectId: website, remote: "git@github.com:acme/website.git", defaultBranch: "main" },
    { projectId: api, remote: "https://deploy:secret@git.example.com/acme/api.git", defaultBranch: "trunk" }]);
  const directory = await checkout({ origin: "https://github.com/acme/website" });
  expect((await inside(directory, () => cli(["plugin", "otti", "project"]))).stdout).toBe("PROJECT  BRANCH  REMOTE  NAME\nwebsite  main    origin  Website");
  const found = await json(["plugin", "otti", "project", "ssh://git@git.example.com/acme/api.git"]);
  expect(found.projects).toMatchObject([{ slug: "api", mapping: { remote: "https://git.example.com/acme/api.git", defaultBranch: "trunk" } }]);
  const listed = await cli(["plugin", "otti", "mappings"]);
  expect(listed.stdout).toBe([
    "PROJECT  REMOTE                                BRANCH  NAME",
    "website  git@github.com:acme/website.git       main    Website",
    "api      https://git.example.com/acme/api.git  trunk   API",
  ].join("\n"));
  expect(JSON.stringify([found, await json(["plugin", "otti", "mappings"])])).not.toContain("secret");
  expect(await cli(["plugin", "otti", "project", "acme/website-docs"])).toMatchObject({ code: 1, error: expect.stringContaining("threadline plugin otti mappings lists the project mappings you can read.") });
  // plugin r5d, by the plugin's ID, runs the same commands.
  expect(await inside(directory, () => cli(["plugin", "r5d", "project"]))).toEqual(await inside(directory, () => cli(["plugin", "otti", "project"])));
  expect(await cli(["plugin", "r5d", "mappings"])).toEqual(listed);
  expect(await cli(["plugin", "r5d", "project", "acme/website-docs"])).toEqual(await cli(["plugin", "otti", "project", "acme/website-docs"]));
});

test("plugin otti link links your own session and shows the issue on it with r5dctl; unlink removes both", async () => {
  await enableR5d();
  const target = await issue("# Agent work");
  const number = target.number, url = canonical(number);
  const linked = await json(["plugin", "otti", "link", String(number)]);
  expect(linked).toMatchObject({
    issue: { id: target.id, number, title: "Agent work", url },
    r5d: { baseUrl: "https://r5d.example", team: "acme" },
    links: [{ url: `${team}/s/agent`, kind: "session", title: "Agent on main", available: true }],
    workItem: { url, label: `team!${number}`, shortLabel: `!${number}`, title: "Agent work", icon: "issue" },
    shared: null, workItemAdded: true,
  });
  expect(linked.badges.map((badge: { externalId: string; status: string }) => [badge.externalId, badge.status])).toEqual([["session:agent", "Running"]]);
  const added = ["-s", "agent", "session", "work-items", "add", `--url=${url}`, `--label=team!${number}`, `--short-label=!${number}`, "--title=Agent work", "--icon=issue"];
  expect(calls()).toEqual([added]);
  // Linking again changes nothing on the server and refreshes the work item.
  expect(await cli(["plugin", "otti", "link", `!${number}`])).toMatchObject({ code: 0, stderr: "",
    stdout: `Linked Octomerge session Agent on main to !${number} Agent work.\n${url}\nThe session shows the issue in Octomerge as team!${number}.` });
  expect(calls()).toEqual([added, added]);
  const shown = await cli(["plugin", "otti", "links", String(number)]);
  expect(shown.stdout).toMatch(/^Octomerge:\s+team acme at https:\/\/r5d\.example$/m);
  expect(shown.stdout).toMatch(/^Manual links:\s+session Agent on main \(available\) {2}https:\/\/r5d\.example\/t\/acme\/s\/agent$/m);
  expect(shown.stdout).toMatch(/^Badges:\s+Agent on main \(Running\) {2}https:\/\/r5d\.example\/t\/acme\/s\/agent$/m);
  expect(shown.stdout).toMatch(/^\s+Octomerge session Agent on main \(Running\)$/m);
  // The issue page shows the badge's sessions the same way.
  expect((await cli(["issue", "view", String(number)])).stdout).toMatch(/^\s+Octomerge session Agent on main \(Running\)$/m);
  expect((await json(["plugin", "otti", "links", String(number)], { THREADLINE_TOKEN: state.readKey })).links).toEqual(linked.links);

  const unlinked = await json(["plugin", "otti", "unlink", String(number)]);
  expect(unlinked).toMatchObject({ links: [], removed: [{ url: `${team}/s/agent`, kind: "session" }], workItemRemoved: true });
  expect(calls().at(-1)).toEqual(["-s", "agent", "session", "work-items", "remove", `--url=${url}`]);
  expect((await cli(["plugin", "otti", "unlink", String(number)])).stdout).toContain(`!${number} had no manual link to Octomerge session agent (your session); no link was removed.`);

  // Other sessions and branches are linked without touching any session's work items.
  const before = calls().length;
  expect((await json(["plugin", "otti", "link", String(number), "--session", "other"])).links.map((link: { title: string }) => link.title)).toEqual(["Other agent"]);
  expect((await json(["plugin", "otti", "link", String(number), "--url", `${team}/github.com/acme/website/tree/main`])).links.map((link: { kind: string }) => link.kind)).toEqual(["session", "branch"]);
  expect((await json(["plugin", "otti", "link", String(number), "--no-work-item"])).workItemAdded).toBe(false);
  expect((await json(["plugin", "otti", "unlink", String(number), "--session", "other"])).removed.map((link: { title: string }) => link.title)).toEqual(["Other agent"]);
  expect(calls()).toHaveLength(before);
  expect(await cli(["plugin", "otti", "link", String(number), "--session", "unshared"])).toMatchObject({ code: 1,
    error: `HTTP 400: Session unshared is not shared with the Octomerge team "acme". Share it read-only with that team in Octomerge, then link it again. Or run this command again with --share, which shares the session first.` });
  expect(await cli(["plugin", "otti", "link", String(number)], { THREADLINE_TOKEN: state.readKey })).toMatchObject({ code: 4 });
  expect(calls()).toHaveLength(before);
});

test("plugin otti link suggests --share for an unshared session, in this server's words and in earlier servers'", async () => {
  await enableR5d();
  const number = String((await issue("# Unshared")).number);
  const hint = " Or run this command again with --share, which shares the session first.";
  // A workspace that names the service otherwise gets the refusal in its own name.
  await state.app.plugins.update("default", "r5d", { enabled: true, values: { displayName: "Acme Agents" } }, account());
  expect(await cli(["plugin", "otti", "link", number, "--session", "unshared"])).toMatchObject({ code: 1,
    error: `HTTP 400: Session unshared is not shared with the Acme Agents team "acme". Share it read-only with that team in Acme Agents, then link it again.${hint}` });
  // Earlier servers said "the r5d team"; a refusal for another reason gets no hint.
  const refusals: Record<string, string> = {
    unshared: 'Session unshared is not shared with the r5d team "acme". Share it read-only with that team in r5d, then link it again.',
    full: "An issue can have at most 50 manual r5d links. Remove a saved link first.",
  };
  const old = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const refusal = request.method === "POST" && new URL(request.url).pathname.endsWith("/r5d-links") ? refusals[(await request.clone().json()).sessionId] : undefined;
    return refusal ? Response.json({ error: refusal }, { status: 400 }) : state.app.fetch(request, { remoteAddress: "127.0.0.1" });
  } });
  try {
    const env = { THREADLINE_HOST: `http://127.0.0.1:${old.port}` };
    expect(await cli(["plugin", "otti", "link", number, "--session", "unshared"], env)).toMatchObject({ code: 1, error: `HTTP 400: ${refusals.unshared}${hint}` });
    expect(await cli(["plugin", "otti", "link", number, "--session", "full"], env)).toMatchObject({ code: 1, error: `HTTP 400: ${refusals.full}` });
  } finally { old.stop(true); }
  expect(calls()).toEqual([]);
});

test("plugin otti link --share shares the session with the plugin's team first, and only when the link can succeed", async () => {
  await enableR5d();
  const [first, second] = [await issue("# Shared work"), await issue("# Not linked")];
  const here = { OTTI_BASE_URL: "https://r5d.example" };
  const shared = await json(["plugin", "otti", "link", String(first.number), "--share"], here);
  expect(shared).toMatchObject({ shared: { team: "acme" }, workItemAdded: true, links: [{ kind: "session", title: "Agent on main" }] });
  expect(calls().map((call) => call.slice(0, 5))).toEqual([["share", "session", "agent", "--team=acme"], ["-s", "agent", "session", "work-items", "add"]]);
  expect((await cli(["plugin", "otti", "link", String(first.number), "--share", "--session", "other"], here)).stdout).toContain("Shared the session read-only with Octomerge team acme first.");
  expect(calls().at(-1)).toEqual(["share", "session", "other", "--team=acme"]);
  rmSync(log, { force: true });
  // Nothing is shared unless the link can be made: another Octomerge deployment, a read-only key, an issue you cannot edit.
  const attempt = (env: Env) => cli(["plugin", "otti", "link", String(second.number), "--share"], { ...here, ...env });
  expect(await attempt({ OTTI_BASE_URL: "https://r5d.dev" })).toMatchObject({ code: 1, error: "This session runs on https://r5d.dev, but the workspace's Octomerge plugin follows https://r5d.example. Nothing was shared or linked." });
  expect(await attempt({ THREADLINE_TOKEN: state.readKey })).toMatchObject({ code: 4, error: "Linking needs a read-and-write key, and this key is read-only. Nothing was shared or linked." });
  state.app.db.query("INSERT INTO workspace_project_access(workspaceId,userId,projectId,access) VALUES ('default',?,?,'read')").run(state.alice, await projectId("website"));
  expect(await attempt({ THREADLINE_TOKEN: state.aliceKey })).toMatchObject({ code: 4, error: `You cannot edit !${second.number}, so you cannot link work to it. Nothing was shared or linked.` });
  expect(calls()).toEqual([]);
  // A failed share links nothing.
  expect(await attempt({ FAKE_FAIL: "Team not found (team_not_found)" })).toMatchObject({ code: 1, error: "r5dctl could not share the session with Octomerge team acme: Team not found (team_not_found). Nothing was linked." });
  expect(calls()).toEqual([["share", "session", "agent", "--team=acme"]]);
  expect(await attempt({ PATH: withoutOctomerge })).toMatchObject({ code: 1, error: "--share needs otti, which is not installed here. Share the session with the team in Octomerge, then link it without --share. Nothing was linked." });
  expect((await rest(`/api/issues/${second.id}/r5d-links`)).links).toEqual([]);
});

test("plugin otti link reads OTTI_SESSION_ID and OTTI_BASE_URL, and R5D_SESSION_ID and R5D_BASE_URL where they are unset", async () => {
  await enableR5d();
  const [first, second] = [await issue("# Older shell"), await issue("# Both names")];
  // A shell from before Octomerge renamed its variables: R5D_SESSION_ID is your own session.
  const older = { OTTI_SESSION_ID: undefined, R5D_SESSION_ID: "agent" };
  expect(await json(["plugin", "otti", "link", String(first.number)], older)).toMatchObject({ links: [{ kind: "session", title: "Agent on main" }], workItemAdded: true });
  expect(calls().map((call) => call.slice(0, 5))).toEqual([["-s", "agent", "session", "work-items", "add"]]);
  expect((await cli(["plugin", "otti", "unlink", String(first.number)], older)).stdout).toContain("Removed the issue from the session's work items in Octomerge.");
  // Where both are set, OTTI_SESSION_ID wins.
  expect(await json(["plugin", "otti", "link", String(second.number)], { OTTI_SESSION_ID: "agent", R5D_SESSION_ID: "other" }))
    .toMatchObject({ links: [{ title: "Agent on main" }], workItemAdded: true });
  expect(calls().map((call) => call.slice(0, 2))).toEqual([["-s", "agent"], ["-s", "agent"], ["-s", "agent"]]);
  // A malformed session ID is reported by the variable it came from.
  expect(await cli(["plugin", "otti", "link", "1"], { ...older, R5D_SESSION_ID: "a b" })).toMatchObject({ code: 2, error: "R5D_SESSION_ID is not an Octomerge session ID; pass --session ID." });
  expect(await cli(["plugin", "otti", "link", "1"], { OTTI_SESSION_ID: "a b", R5D_SESSION_ID: "agent" })).toMatchObject({ code: 2, error: "OTTI_SESSION_ID is not an Octomerge session ID; pass --session ID." });
  // --share checks the deployment the session runs on: OTTI_BASE_URL, or else R5D_BASE_URL.
  rmSync(log, { force: true });
  const share = (env: Env) => cli(["plugin", "otti", "link", String(first.number), "--share"], env);
  const elsewhere = "This session runs on https://r5d.dev, but the workspace's Octomerge plugin follows https://r5d.example. Nothing was shared or linked.";
  expect(await share({ ...older, R5D_BASE_URL: "https://r5d.dev" })).toMatchObject({ code: 1, error: elsewhere });
  expect(await share({ OTTI_BASE_URL: "https://r5d.dev", R5D_BASE_URL: "https://r5d.example" })).toMatchObject({ code: 1, error: elsewhere });
  expect(calls()).toEqual([]);
  expect(await share({ OTTI_BASE_URL: "https://r5d.example", R5D_BASE_URL: "https://r5d.dev" })).toMatchObject({ code: 0 });
  expect(await share({ ...older, R5D_BASE_URL: "https://r5d.example" })).toMatchObject({ code: 0 });
  expect(calls().map((call) => call.slice(0, 3))).toEqual([["share", "session", "agent"], ["-s", "agent", "session"], ["share", "session", "agent"], ["-s", "agent", "session"]]);
});

test("plugin otti link reports r5dctl problems without hiding the link it made", async () => {
  await enableR5d();
  const target = await issue("# Work items");
  const failed = await cli(["plugin", "otti", "link", String(target.number)], { FAKE_FAIL: "Session not found (session_not_found)" });
  expect(failed).toMatchObject({ code: 1, error: `Linked the session to !${target.number}, but r5dctl could not add the issue to the session's work items: Session not found (session_not_found). Linking again changes nothing, so the command can be retried.` });
  expect(failed.stdout).toStartWith(`Linked Octomerge session Agent on main to !${target.number} Work items.`);
  expect((await rest(`/api/issues/${target.id}/r5d-links`)).links).toHaveLength(1);
  const missing = await cli(["plugin", "otti", "link", String(target.number)], { PATH: withoutOctomerge });
  expect(missing).toMatchObject({ code: 0, stderr: "threadline: warning: otti is not installed here, so the session's work items in Octomerge are unchanged." });
  expect(missing.stdout).not.toContain("The session shows the issue");
  expect(await cli(["plugin", "otti", "link", String(target.number)], { OTTI_SESSION_ID: undefined }))
    .toMatchObject({ code: 2, error: "Pass --session ID or --url URL: OTTI_SESSION_ID is not set, so there is no session of your own." });
});

test("plugin otti link and unlink run otti, and r5dctl only where there is no otti, never both", async () => {
  await enableR5d();
  const target = await issue("# Renamed CLI");
  const number = target.number, url = canonical(number);
  const added = ["-s", "agent", "session", "work-items", "add", `--url=${url}`, `--label=team!${number}`, `--short-label=!${number}`, "--title=Renamed CLI", "--icon=issue"];
  // Where both exist, otti runs, once for each change, and r5dctl never does.
  const both = { PATH: `${join(fake, "otti")}${delimiter}${defaults().PATH}` };
  expect(await json(["plugin", "otti", "link", String(number), "--share"], both)).toMatchObject({ shared: { team: "acme" }, workItemAdded: true });
  expect(runs()).toEqual([["otti", "share", "session", "agent", "--team=acme"], ["otti", ...added]]);
  rmSync(log, { force: true });
  // A failing otti is reported by its name and never retried as r5dctl.
  expect(await cli(["plugin", "otti", "link", String(number), "--share"], { ...both, FAKE_FAIL: "Team not found (team_not_found)" }))
    .toMatchObject({ code: 1, error: "otti could not share the session with Octomerge team acme: Team not found (team_not_found). Nothing was linked." });
  expect(await cli(["plugin", "otti", "unlink", String(number)], { ...both, FAKE_FAIL: "Session not found (session_not_found)" }))
    .toMatchObject({ code: 1, error: "Removed the manual link, but otti could not remove the issue from the session's work items: Session not found (session_not_found)." });
  expect(runs()).toEqual([["otti", "share", "session", "agent", "--team=acme"], ["otti", "-s", "agent", "session", "work-items", "remove", `--url=${url}`]]);
  rmSync(log, { force: true });
  // Where only r5dctl exists, as in agents' shells from before 2026-11-20, it runs instead.
  expect(await json(["plugin", "otti", "link", String(number)])).toMatchObject({ workItemAdded: true });
  expect(runs()).toEqual([["r5dctl", ...added]]);
});

test("plugin r5d, by the plugin's ID, runs the same commands as plugin otti, with the same output", async () => {
  await enableR5d();
  const target = await issue("# Either spelling");
  const number = String(target.number);
  // Linking again changes nothing, so each spelling links the same way and refreshes the same work item.
  const linked = await cli(["plugin", "r5d", "link", number, "--share"]);
  expect(linked).toMatchObject({ code: 0, stderr: "", stdout: expect.stringContaining(`Linked Octomerge session Agent on main to !${number} Either spelling.`) });
  expect(await cli(["plugin", "otti", "link", number, "--share"])).toEqual(linked);
  const [first, second] = [calls().slice(0, 2), calls().slice(2)];
  expect(first.map((call) => call.slice(0, 3))).toEqual([["share", "session", "agent"], ["-s", "agent", "session"]]);
  expect(second).toEqual(first);
  expect(await json(["plugin", "r5d", "links", number])).toEqual(await json(["plugin", "otti", "links", number]));
  expect((await cli(["plugin", "r5d", "unlink", number])).stdout).toContain(`Removed the manual link to Octomerge session Agent on main from !${number} Either spelling.`);
  expect(calls().at(-1)!.slice(0, 5)).toEqual(["-s", "agent", "session", "work-items", "remove"]);
});

test("plugin commands follow an issue URL's workspace and check usage before any request", async () => {
  for (const [argv, error] of [
    [["plugin", "otti", "link"], "plugin otti link expects one issue: plugin otti link ISSUE."],
    // Messages spell the commands plugin otti, also when they ran as plugin r5d.
    [["plugin", "r5d", "link"], "plugin otti link expects one issue: plugin otti link ISSUE."],
    [["plugin", "otti", "link", "abc"], "Expected an issue number, !NUMBER or issue URL, not \"abc\"."],
    [["plugin", "otti", "link", "1", "--session", "a b"], "--session takes an Octomerge session ID, such as your own OTTI_SESSION_ID."],
    [["plugin", "otti", "link", "1", "--url", " "], "--url takes a session or branch URL from the team's pages in Octomerge."],
    [["plugin", "otti", "link", "1", "--session", "x", "--url", `${team}/s/x`], "Use only one of --session and --url."],
    [["plugin", "otti", "link", "1", "--url", `${team}/s/x`, "--share"], "--share shares a session: link it by --session or as your own session, not by --url."],
    [["plugin", "otti", "link", "1", "--bogus"], "Unsupported option: --bogus"],
    [["plugin", "otti", "links", "1", "--share"], "Unsupported option: --share"],
    [["plugin", "otti", "links", "1", "-o", "wide"], "-o wide applies to list output, not plugin otti links."],
    [["plugin", "r5d", "links", "1", "-o", "wide"], "-o wide applies to list output, not plugin otti links."],
    [["plugin", "r5d", "links", "http://elsewhere.example/w/team/issues/1"], "Issue URL must belong to THREADLINE_HOST and have no credentials, query or fragment."],
    [["plugin", "otti", "nope"], "The Octomerge plugin has no command nope. Its commands: link, unlink, links, project, mappings. Run threadline plugin otti --help."],
    [["plugin", "r5d", "nope"], "The Octomerge plugin has no command nope. Its commands: link, unlink, links, project, mappings. Run threadline plugin otti --help."],
    [["plugin", "github", "project", "a", "b"], "plugin github project takes at most one remote."],
    [["plugin", "github", "nope"], "The GitHub plugin has no command nope. Its commands: project, mappings. Run threadline plugin github --help."],
    [["plugin", "gitmcp", "nope"], "The git-mcp plugin has no command nope. Its commands: project, mappings. Run threadline plugin git-mcp --help."],
    [["plugin", "nope", "x"], "No plugin nope has CLI commands. Plugins with commands: github, git-mcp, otti. Run threadline plugin list."],
    [["plugin", "list", "extra"], "plugin list expects 0 positional argument(s)."],
  ] as [string[], string][]) expect(await cli(argv, { THREADLINE_HOST: "http://127.0.0.1:9" })).toEqual({ code: 2, stdout: "", stderr: "", error });
  await enableR5d();
  state.app.db.query("INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES ('second','other','Other','hidden',?)").run(timestamp);
  state.app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'admin','full')").run(state.richie);
  const target = await issue("# Here");
  expect(await cli(["plugin", "otti", "links", `${state.host}/w/other/issues/1`])).toMatchObject({ code: 2, error: "Issue URL workspace conflicts with --workspace or THREADLINE_WORKSPACE." });
  expect(await cli(["plugin", "otti", "links", `${state.host}/w/other/issues/1`], { THREADLINE_WORKSPACE: undefined })).toMatchObject({ code: 1, error: expect.stringMatching(/^The Octomerge plugin is not enabled for you in workspace other/) });
  expect((await json(["plugin", "otti", "links", `${state.host}/w/team/issues/${target.number}`], { THREADLINE_WORKSPACE: undefined })).issue.number).toBe(target.number);
  expect((await json(["plugin", "r5d", "links", `${state.host}/w/team/issues/${target.number}`], { THREADLINE_WORKSPACE: undefined })).issue.number).toBe(target.number);
  expect(calls()).toEqual([]);
});

test("servers before 0.50.0 keep plugin settings from API keys: commands that need none still work", async () => {
  // Such a server refuses /api/plugins to keys; everything else is this test's server.
  const old = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => new URL(request.url).pathname === "/api/plugins"
    ? Response.json({ error: "API key does not allow this operation" }, { status: 403 }) : state.app.fetch(request, { remoteAddress: "127.0.0.1" }) });
  try {
    const env = { THREADLINE_HOST: `http://127.0.0.1:${old.port}`, OTTI_BASE_URL: "https://r5d.example" };
    await enableR5d();
    const target = await issue("# Old server");
    expect((await json(["plugin", "list"], env)).plugins.map((plugin: { enabled: unknown }) => plugin.enabled)).toEqual([null, null, null]);
    expect((await cli(["plugin", "list"], env)).stdout).toContain("otti     Octomerge  unknown  link, unlink, links, project, mappings\n\nThis server does not tell API keys which plugins are enabled (Threadline 0.50.0 or newer does).");
    expect(await cli(["plugin", "otti", "mappings"], env)).toMatchObject({ code: 1, error: "threadline plugin otti mappings reads the Octomerge plugin's settings, which this server gives only to browsers: it needs Threadline 0.50.0 or newer." });
    // --share finds the team through the link route, and the work item uses the CLI's host.
    const linked = await json(["plugin", "otti", "link", String(target.number), "--share"], env);
    expect(linked).toMatchObject({ shared: { team: "acme" }, links: [{ title: "Agent on main" }], workItem: { url: `http://127.0.0.1:${old.port}/w/team/issues/${target.number}` } });
    expect(calls()[0]).toEqual(["share", "session", "agent", "--team=acme"]);
  } finally { old.stop(true); }
});

test("plugin help lists the plugins' commands, spelled plugin otti for the Octomerge plugin", async () => {
  const help = await cli(["plugin", "--help"]);
  expect(help.stdout).toContain("  plugin list\n  plugin github project [REMOTE]\n  plugin github mappings\n  plugin git-mcp project [REMOTE]\n  plugin git-mcp mappings\n  plugin otti link ISSUE [--session ID | --url URL] [--share] [--no-work-item]\n");
  expect((await cli(["plugin"])).stdout).toBe(help.stdout);
  const otti = await cli(["plugin", "otti"]);
  expect(otti.stdout).toContain("plugin otti link links Octomerge work to an issue");
  expect(otti.stdout).toContain("your own session (OTTI_SESSION_ID, or R5D_SESSION_ID\nin older shells)");
  expect(otti.stdout).toContain("\nThe same commands run as plugin r5d, by the plugin's ID.\n");
  expect(otti.stdout).not.toContain("plugin github project");
  // Help for the r5d spelling is the same help.
  for (const argv of [["plugin", "otti", "--help"], ["plugin", "r5d"], ["plugin", "r5d", "--help"], ["plugin", "r5d", "link", "--help"], ["plugin", "otti", "link", "-h"]])
    expect((await cli(argv)).stdout).toBe(otti.stdout);
  expect((await cli(["plugin", "github", "project", "--help"])).stdout).toContain("  plugin github project [REMOTE]\n");
  const gitmcp = await cli(["plugin", "git-mcp"]);
  expect(gitmcp.stdout).toContain("  plugin list\n  plugin git-mcp project [REMOTE]\n  plugin git-mcp mappings\n");
  expect(gitmcp.stdout).toContain("A remote matches when its host is the plugin's git-mcp server");
  expect((await cli(["plugin", "gitmcp", "--help"])).stdout).toBe(gitmcp.stdout);
  const all = (await cli(["--help"])).stdout;
  expect(all).toContain("  plugin otti unlink ISSUE [--session ID | --url URL] [--no-work-item]\n");
  // No help line spells a command plugin r5d or plugin gitmcp.
  expect(all).not.toMatch(/^ {2}plugin (?:r5d|gitmcp) /m);
  expect(calls()).toEqual([]);
});
