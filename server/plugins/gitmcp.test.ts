import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app";
import { gitmcpMappings, gitmcpPlugin, versionAtLeast, type GitMcpChange } from "./gitmcp";
import type { ExternalLink } from "../../shared/plugins";

// Local-only coverage of the git-mcp plugin: a git-mcp server is answered
// in-process, and the plugin's own task and hooks are off unless a test turns them on.
const SERVER = "https://git.example.com";
const TOKEN = "gmp_fixture_token";
const timestamp = "2026-01-01T00:00:00.000Z";
let directory: string, app: ReturnType<typeof createApp>, cookie: string, actor: string;
let changes: (GitMcpChange & { body: string })[];
let config: Record<string, unknown>;
let requests: string[], foreign: string[];
const realFetch = globalThis.fetch;

async function request(path: string, method = "GET", body?: unknown, as = cookie) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: as, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
const change = (number: number, fields: Partial<GitMcpChange & { body: string }> = {}): GitMcpChange & { body: string } => ({
  id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`, number, kind: "merge_request", title: `Change ${number}`,
  state: "open", draft: false, targetBranch: "main", updatedAt: timestamp, mergedAt: null, body: "", ...fields,
});
const merged = (number: number, at: string, fields: Partial<GitMcpChange & { body: string }> = {}) =>
  change(number, { state: "merged", mergedAt: at, updatedAt: at, ...fields });
async function issue(body: string) {
  return (await request("projects/one/issues", "POST", { body, labels: [] })).data.issue as { id: string; number: number; updatedAt: string };
}
const links = async (id: string) => (await request(`issues/${id}/external-links`)).data.links as ExternalLink[];
const settings = (values: Record<string, unknown> = {}) => ({ enabled: true, values: { baseUrl: SERVER, token: TOKEN, projects: [{ projectId: "p1", repository: "acme/one" }], ...values } });
const save = (values?: Record<string, unknown>) => request("workspaces/test/plugins/gitmcp", "PUT", settings(values));
const poll = () => request("workspaces/test/plugins/gitmcp/poll", "POST", {});

/** git-mcp's list order and filters, as far as the plugin uses them. */
function list(url: URL) {
  const state = url.searchParams.get("state") ?? "open";
  const numbers = url.searchParams.get("number")?.split(",").map(Number);
  const limit = Number(url.searchParams.get("limit") ?? 30), offset = Number(url.searchParams.get("cursor") ?? 0);
  const items = changes
    .filter((item) => state === "all" || item.state === state)
    .filter((item) => !numbers || numbers.includes(item.number))
    .sort((a, b) => url.searchParams.get("sort") === "updated"
      ? b.updatedAt.localeCompare(a.updatedAt) || b.number - a.number : b.number - a.number)
    .map(({ body: _, ...summary }) => summary);
  const page = items.slice(offset, offset + limit);
  return { items: page, nextCursor: offset + limit < items.length ? String(offset + limit) : null };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-gitmcp-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 9).toString("base64"), migrationWorkspaceSlug: "test",
    pluginDefinitions: [{ ...gitmcpPlugin, task: undefined, hook: undefined }] });
  app.db.query("INSERT INTO projects (id,slug,name,description,createdAt,workspaceId) VALUES ('p1','one','One','',?,'default')").run(timestamp);
  app.db.query("INSERT INTO projects (id,slug,name,description,createdAt,workspaceId) VALUES ('p2','two','Two','',?,'default')").run(timestamp);
  actor = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(actor, "Administrator", `${actor}@test.invalid`, "member", timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(actor);
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), actor, Date.now() + 600000);
  cookie = `session=${token}`;
  changes = [];
  requests = [];
  foreign = [];
  config = { productName: "git-mcp", version: "0.3.0", baseUrl: SERVER };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    // Nothing ever reaches the network: other servers are recorded and unreachable.
    if (url.origin !== SERVER) { foreign.push(url.href); return new Response("Unreachable", { status: 502 }); }
    requests.push(`${url.pathname}${url.search}`);
    if (url.pathname === "/api/config") return Response.json(config);
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${TOKEN}`) return Response.json({ error: { code: "unauthorized", message: "Sign in" } }, { status: 401 });
    if (url.pathname === "/api/me") return Response.json({ user: { handle: "bot" } });
    if (url.pathname === "/api/repos/acme/one") return Response.json({ fullName: "acme/one", defaultBranch: "main" });
    if (url.pathname === "/api/repos/acme/one/changes") return Response.json(list(url));
    const found = changes.find((item) => url.pathname === `/api/repos/acme/one/changes/${item.number}`);
    return found ? Response.json(found) : Response.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  }) as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  await app.plugins.close();
  app.db.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("git-mcp settings", () => {
  test("map namespace/name repositories, lowercase", () => {
    expect(gitmcpMappings({ projects: [{ projectId: "p1", repository: " Acme/My.Repo_1 " }] })).toEqual([{ projectId: "p1", repository: "acme/my.repo_1" }]);
    for (const repository of ["acme", "acme/one/two", "a/one", "acme/.hidden", "acme/one.git", "acme/one.", "acme/o..ne", "-acme/one", "https://git.example.com/acme/one"])
      expect(() => gitmcpMappings({ projects: [{ projectId: "p1", repository }] })).toThrow("Use git-mcp namespace/repository mappings");
  });

  test("compare git-mcp versions", () => {
    expect(["0.3.0", "0.3.1", "0.10.0", "1.0.0", "0.3.0-dev"].map((version) => versionAtLeast(version, "0.3.0"))).toEqual([true, true, true, true, true]);
    expect(["0.2.9", "0.2.0", "", "dev", null].map((version) => versionAtLeast(version, "0.3.0"))).toEqual([false, false, false, false, false]);
  });

  test("check the server, its version, its address, the token and every repository before saving", async () => {
    config = { productName: "Gitea", version: "1.0.0", baseUrl: SERVER };
    expect(await save()).toEqual({ status: 400, data: { error: `${SERVER} is not a git-mcp server. Check the git-mcp base URL.` } });
    config = { productName: "git-mcp", version: "0.2.0", baseUrl: SERVER };
    expect(await save()).toEqual({ status: 400, data: { error: `git-mcp 0.2.0 at ${SERVER} is too old: the plugin needs git-mcp 0.3.0 or newer.` } });
    config = { productName: "git-mcp", version: "0.3.0", baseUrl: "https://git.internal.example" };
    expect((await save()).data.error).toStartWith("This git-mcp server's address is https://git.internal.example: use it as the git-mcp base URL");
    config = { productName: "git-mcp", version: "0.3.0", baseUrl: SERVER };
    expect((await save({ token: "gmp_wrong" })).data.error).toStartWith("git-mcp refused the token for acme/one.");
    expect((await save({ projects: [{ projectId: "p1", repository: "acme/missing" }] })).data.error).toBe("git-mcp has no repository acme/missing that the token's user can read.");
    expect((await save({ baseUrl: "http://git.example.com" })).data.error).toStartWith("HTTPS is required");
    expect((await save({ baseUrl: `${SERVER}/git` })).data.error).toBe("Use the git-mcp base URL without a path, such as https://git.example.com");
    // Nothing was saved by the refused attempts.
    expect(app.db.query("SELECT COUNT(*) AS count FROM workspace_plugin_settings WHERE pluginId='gitmcp'").get()).toEqual({ count: 0 });
    const saved = await save();
    expect(saved.status).toBe(200);
    expect(saved.data.plugin).toMatchObject({ enabled: true, values: { baseUrl: SERVER, projects: [{ projectId: "p1", repository: "acme/one" }] }, hasSecrets: { token: true } });
    expect(JSON.stringify(saved.data)).not.toContain(TOKEN);
    // Members' browsers and the CLI get the server and the mappings, never the token.
    expect((await request("plugins")).data.plugins).toEqual([{ id: "gitmcp", values: { baseUrl: SERVER, projects: [{ projectId: "p1", repository: "acme/one" }] } }]);
  });

  test("a saved token is never sent to another server", async () => {
    expect((await save()).status).toBe(200);
    const moved = await request("workspaces/test/plugins/gitmcp", "PUT", { enabled: true, values: { baseUrl: "https://git2.example.com", projects: [] } });
    expect(moved).toEqual({ status: 400, data: { error: "Re-enter the git-mcp token when changing the git-mcp base URL" } });
    expect(foreign).toEqual([]);
    // With the token entered again, the new server is checked (and here unreachable).
    expect((await request("workspaces/test/plugins/gitmcp", "PUT", { enabled: true, values: { baseUrl: "https://git2.example.com", token: "gmp_other", projects: [] } })).data)
      .toEqual({ error: "No git-mcp server answered at https://git2.example.com. Check the git-mcp base URL." });
    expect(foreign).toEqual(["https://git2.example.com/api/config"]);
  });

  test("only the administrator who saved drives the checks", async () => {
    expect((await save()).status).toBe(200);
    const other = randomUUID();
    app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(other, "Other", `${other}@test.invalid`, "member", timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(other);
    const token = randomBytes(32).toString("base64url");
    app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), other, Date.now() + 600000);
    expect(await request("workspaces/test/plugins/gitmcp/poll", "POST", {}, `session=${token}`)).toEqual({ status: 400, data: { error: "Save the git-mcp settings to bind automation to your account first" } });
    expect(await poll()).toEqual({ status: 200, data: { ok: true } });
    expect(await request("workspaces/test/plugins/r5d/poll", "POST", {})).toEqual({ status: 400, data: { error: "Plugin unavailable" } });
    expect(await request("workspaces/test/plugins/nope/poll", "POST", {})).toEqual({ status: 400, data: { error: "Plugin unavailable" } });
  });
});

describe("git-mcp merge and pull request links", () => {
  test("Closed by links each change with its own title, status and canonical page", async () => {
    const linked = await issue(`# Login\n\nClosed by ${SERVER}/acme/one/merge-requests/12 and closed by ${SERVER}/Acme/One/pulls/13.\n\nClosed by ${SERVER}/acme/one/pulls/14`);
    changes = [change(12, { title: "  Fix the login\n redirect loop " }), change(13, { kind: "pull_request", draft: true }), change(14, { state: "closed" })];
    expect((await save()).status).toBe(200);
    expect(await poll()).toEqual({ status: 200, data: { ok: true } });
    expect((await links(linked.id)).map((link) => [link.title, link.status, link.url, link.tone])).toEqual([
      ["Fix the login redirect loop", "Open", `${SERVER}/acme/one/merge-requests/12`, "info"],
      ["Change 13", "Draft", `${SERVER}/acme/one/pulls/13`, "neutral"],
      // Written as a pull request page, but 14 is a merge request: the link is its real page.
      ["Change 14", "Closed", `${SERVER}/acme/one/merge-requests/14`, "neutral"],
    ]);
    // One list request by number refreshes every linked change; no change is read one by one.
    expect(requests.filter((path) => path.startsWith("/api/repos/acme/one/changes?state=all"))).toEqual(["/api/repos/acme/one/changes?state=all&number=12,13,14&limit=100"]);
    expect(requests.some((path) => /\/changes\/\d+$/.test(path))).toBe(false);

    // Saved links follow their changes on later polls, and keep them after the directive is gone.
    changes = [change(12, { state: "merged", mergedAt: "2025-12-31T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z", title: "Fix the login redirect loop" }), change(13, { kind: "pull_request", updatedAt: "2026-01-02T00:00:00.000Z" }), change(14, { state: "closed" })];
    const current = (await request(`issues/${linked.id}`)).data.issue;
    expect((await request(`issues/${linked.id}`, "PATCH", { body: "# Login\n\nNo directives any more.", expectedUpdatedAt: current.updatedAt })).status).toBe(200);
    await poll();
    expect((await links(linked.id)).map((link) => link.status)).toEqual(["Merged", "Open", "Closed"]);
    // A merge before the mapping started never closes the issue.
    expect((await request(`issues/${linked.id}`)).data.issue.state).toBe("open");
  });

  test("only the mapped repository on the plugin's server, outside code and quotes", async () => {
    const other = await issue([
      "# Elsewhere",
      `Closed by https://git2.example.com/acme/one/merge-requests/12`,
      `Closed by ${SERVER}/acme/other/merge-requests/12`,
      `\`Closed by ${SERVER}/acme/one/merge-requests/12\``,
      `> Closed by ${SERVER}/acme/one/merge-requests/12`,
      `Closed by ${SERVER}/acme/one/merge-requests/12/files`,
    ].join("\n\n"));
    changes = [change(12)];
    expect((await save()).status).toBe(200);
    await poll();
    expect(await links(other.id)).toEqual([]);
    expect(requests.some((path) => path.includes("number="))).toBe(false);
  });

  test("a merge into the default branch closes the issues its description or a directive names, once", async () => {
    const described = await issue("# Speed up the board\n\nNo directive here.");
    const directed = await issue(`# Cache lanes\n\nClosed by ${SERVER}/acme/one/pulls/22`);
    const elsewhere = await issue("# Other branch");
    const drafted = (await request("projects/one/issues", "POST", { body: "# Draft", labels: [], state: "draft" })).data.issue as { id: string; number: number };
    expect((await save()).status).toBe(200);
    const at = new Date(Date.now() + 60000).toISOString();
    changes = [
      merged(21, at, { title: "Cache board lanes", body: `Some text.\n\nCloses http://localhost:3000/w/test/issues/${described.number}\n\nFixes http://localhost:3000/w/test/issues/${drafted.number}` }),
      merged(22, at, { kind: "pull_request", title: "From a fork" }),
      merged(23, at, { targetBranch: "release", body: `Closes http://localhost:3000/w/test/issues/${elsewhere.number}` }),
    ];
    expect(await poll()).toEqual({ status: 200, data: { ok: true } });
    expect((await request(`issues/${described.id}`)).data.issue.state).toBe("closed");
    expect((await request(`issues/${directed.id}`)).data.issue.state).toBe("closed");
    expect((await request(`issues/${elsewhere.id}`)).data.issue.state).toBe("open");
    expect((await request(`issues/${drafted.id}`)).data.issue.state).toBe("draft");
    expect((await links(described.id)).map((link) => [link.title, link.status, link.url])).toEqual([["Cache board lanes", "Merged", `${SERVER}/acme/one/merge-requests/21`]]);
    const comments = (await request(`issues/${described.id}`)).data.comments as { body: string }[];
    expect(comments.map((comment) => comment.body)).toEqual([`Closed automatically after resolving merge request merged: ${SERVER}/acme/one/merge-requests/21`]);
    expect(((await request(`issues/${directed.id}`)).data.comments as { body: string }[]).map((comment) => comment.body))
      .toEqual([`Closed automatically after resolving pull request merged: ${SERVER}/acme/one/pulls/22`]);
    // Only the merges into the default branch are read in full, for their descriptions.
    expect(requests.filter((path) => /\/changes\/\d+$/.test(path)).sort()).toEqual(["/api/repos/acme/one/changes/21", "/api/repos/acme/one/changes/22"]);

    // A processed merge never closes an issue again, even after it is reopened.
    expect((await request(`issues/${described.id}`, "PATCH", { state: "open" })).status).toBe(200);
    requests = [];
    await poll();
    expect((await request(`issues/${described.id}`)).data.issue.state).toBe("open");
    expect(requests.some((path) => /\/changes\/\d+$/.test(path))).toBe(false);
  });

  test("a poll stops reading once a whole page was updated before the mapping started", async () => {
    const old = "2025-06-01T00:00:00.000Z";
    changes = Array.from({ length: 250 }, (_, index) => merged(index + 1, old));
    expect((await save()).status).toBe(200);
    requests = [];
    await poll();
    expect(requests.filter((path) => path.includes("state=merged"))).toEqual(["/api/repos/acme/one/changes?state=merged&sort=updated&limit=100"]);
    // A recent merge sorts first and is processed, though its number is old.
    const closing = await issue("# Old change");
    changes[0] = merged(1, new Date(Date.now() + 60000).toISOString(), { body: `Closes http://localhost:3000/w/test/issues/${closing.number}` });
    requests = [];
    await poll();
    expect((await request(`issues/${closing.id}`)).data.issue.state).toBe("closed");
    // Its page held a recent update, so the next page is read too; the third never is.
    expect(requests.filter((path) => path.includes("state=merged"))).toEqual([
      "/api/repos/acme/one/changes?state=merged&sort=updated&limit=100", "/api/repos/acme/one/changes?state=merged&sort=updated&limit=100&cursor=100"]);
  });

  test("deleting an issue removes what the plugin kept about it", async () => {
    const linked = await issue(`# Linked\n\nClosed by ${SERVER}/acme/one/merge-requests/12`);
    changes = [change(12)];
    expect((await save()).status).toBe(200);
    await poll();
    const marks = () => app.db.query("SELECT key FROM workspace_plugin_state WHERE pluginId='gitmcp' AND key LIKE 'changeUpdated:%'").all();
    expect(marks()).toHaveLength(1);
    expect((await request(`issues/${linked.id}`, "DELETE")).status).toBe(200);
    expect(marks()).toEqual([]);
    expect(app.db.query("SELECT COUNT(*) AS count FROM plugin_links WHERE pluginId='gitmcp'").get()).toEqual({ count: 0 });
  });

  test("an issue's edits link early through the hook", async () => {
    await app.plugins.close();
    app.db.close();
    rmSync(directory, { recursive: true, force: true });
    directory = mkdtempSync(join(tmpdir(), "threadline-gitmcp-"));
    app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 9).toString("base64"), migrationWorkspaceSlug: "test",
      pluginDefinitions: [{ ...gitmcpPlugin, task: undefined }] });
    app.db.query("INSERT INTO projects (id,slug,name,description,createdAt,workspaceId) VALUES ('p1','one','One','',?,'default')").run(timestamp);
    app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(actor, "Administrator", `${actor}@test.invalid`, "member", timestamp);
    app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(actor);
    const token = randomBytes(32).toString("base64url");
    app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), actor, Date.now() + 600000);
    cookie = `session=${token}`;
    changes = [change(31, { title: "Hooked" })];
    expect((await save()).status).toBe(200);
    const linked = await issue(`# Hooked\n\nClosed by ${SERVER}/acme/one/merge-requests/31`);
    for (let attempt = 0; attempt < 50 && !(await links(linked.id)).length; attempt++) await Bun.sleep(20);
    expect((await links(linked.id)).map((link) => [link.title, link.status])).toEqual([["Hooked", "Open"]]);
  });
});
