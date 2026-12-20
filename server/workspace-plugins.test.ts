import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { r5dPlugin } from "./plugins/r5d";
import { githubPlugin } from "./plugins/github";
import type { PluginDefinition } from "./plugins";
import type { User } from "../shared/types";

// Local-only regression coverage: the real plugin definitions without their
// network checks, feed task and hooks. Each test owns its mkdtemp directory.
const definitions: PluginDefinition[] = [
  { ...r5dPlugin, check: undefined, task: undefined },
  { ...githubPlugin, check: undefined, task: undefined, hook: undefined },
];
const timestamp = "2026-01-01T00:00:00.000Z";
const r5dValues = { baseUrl: "https://r5d.example", team: "acme", apiKey: "otti_team_fixture-key", launchPrompt: "Implement {url}", projects: [] };
let directory: string, app: ReturnType<typeof createApp>;
let administrator: User, owner: User, member: User, outsider: User, root: User;
function account(name: string, role: "admin" | "member" = "member"): User {
  const id = randomUUID(), email = `${id}@test.invalid`;
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(id, name, email, role, timestamp);
  return { id, name, email, role, createdAt: timestamp };
}
function join_(workspaceId: string, user: User, role: "admin" | "member", defaultAccess = "full") {
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET role=excluded.role,defaultAccess=excluded.defaultAccess")
    .run(workspaceId, user.id, role, defaultAccess);
}
function session(user: User) {
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), user.id, Date.now() + 60000);
  return `session=${token}`;
}
async function request(user: User, path: string, method = "GET", body?: unknown, workspace = "test") {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: session(user), Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": workspace },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const plugin = (data: { plugins: { id: string }[] }, id: string) => data.plugins.find((item) => item.id === id) as any;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-workspace-plugins-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 41).toString("base64"), migrationWorkspaceSlug: "test", pluginDefinitions: definitions });
  app.db.query("INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES ('second','second','Second','hidden',?)").run(timestamp);
  app.db.query("INSERT INTO projects (id,slug,name,description,createdAt,workspaceId) VALUES ('p1','one','One','',?,'default'),('p2','two','Two','',?,'second')").run(timestamp, timestamp);
  administrator = account("Administrator"); join_("default", administrator, "admin");
  owner = account("Owner"); join_("default", owner, "member", "read");
  app.db.query("UPDATE workspaces SET ownerId=? WHERE id='default'").run(owner.id);
  member = account("Member"); join_("default", member, "member");
  outsider = account("Outsider"); join_("second", outsider, "admin");
  // New instance administrators are enrolled in Default; they are not members of Second.
  root = account("Root", "admin");
});
afterEach(async () => { await app.plugins.close(); app.db.close(); rmSync(directory, { recursive: true, force: true }); });

describe("workspace plugin settings", () => {
  test("instance Administration no longer configures plugins", async () => {
    for (const [method, path] of [["GET", "admin/plugins"], ["PUT", "admin/plugins/r5d"], ["POST", "admin/plugins/github/poll"]] as const)
      expect((await request(root, path, method, method === "GET" ? undefined : { enabled: false, values: {} })).status).toBe(404);
  });

  test("workspace administrators configure their own workspace only", async () => {
    const before = await request(administrator, "workspaces/test/plugins");
    expect(before.status).toBe(200);
    expect(before.data.plugins.map((item: any) => [item.id, item.enabled, item.status.state])).toEqual([["r5d", false, "disabled"], ["github", false, "disabled"]]);
    const saved = await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: { ...r5dValues, projects: [{ projectId: "p1", remote: "https://github.com/acme/one.git", defaultBranch: "main" }] } });
    expect(saved.status).toBe(200);
    expect(saved.data.plugin).toMatchObject({ id: "r5d", enabled: true, hasSecrets: { apiKey: true }, status: { state: "running" } });
    expect(JSON.stringify(saved.data)).not.toContain(r5dValues.apiKey);
    // Another workspace's project cannot be mapped, and the other workspace is unaffected.
    const foreign = await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: { projects: [{ projectId: "p2", remote: "https://github.com/acme/two.git", defaultBranch: "main" }] } });
    expect(foreign).toEqual({ status: 400, data: { error: "Invalid project mapping" } });
    expect(plugin((await request(outsider, "workspaces/second/plugins")).data, "r5d")).toMatchObject({ enabled: false, hasSecrets: { apiKey: false } });
    expect((await request(administrator, "workspaces/second/plugins")).status).toBe(404);
    expect((await request(outsider, "workspaces/test/plugins/r5d", "PUT", { enabled: false, values: {} })).status).toBe(403);
    // Members read the enabled plugins of the workspace they are in, nothing else.
    const visible = await request(member, "plugins");
    expect(visible.status).toBe(200);
    expect(visible.data.plugins).toEqual([{ id: "r5d", values: { baseUrl: r5dValues.baseUrl, team: "acme", displayName: "", launchPrompt: "Implement {url}", projects: [{ projectId: "p1", remote: "https://github.com/acme/one.git", defaultBranch: "main" }] } }]);
    expect((await request(outsider, "plugins", "GET", undefined, "second")).data.plugins).toEqual([]);
    expect((await request(outsider, "plugins", "GET", undefined, "test")).status).toBe(404);
    // Disabling in one workspace leaves the saved key for re-enabling.
    const disabled = await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: false, values: {} });
    expect(disabled.data.plugin).toMatchObject({ enabled: false, hasSecrets: { apiKey: true }, status: { state: "disabled" } });
    expect((await request(member, "plugins")).data.plugins).toEqual([]);
  });

  test("the r5d plugin is Octomerge by default, and a workspace's Display name renames it for its members", async () => {
    const r5dOf = async (user: User, workspace = "test") => plugin((await request(user, `workspaces/${workspace}/plugins`)).data, "r5d");
    const before = await r5dOf(administrator);
    expect(before).toMatchObject({ id: "r5d", name: "Octomerge", enabled: false, values: { baseUrl: "https://octomerge.dev", team: "", displayName: "" } });
    expect(before.fields.map((field: { name: string; label: string }) => [field.name, field.label])).toEqual([
      ["baseUrl", "Octomerge base URL"], ["team", "Team URL name"], ["apiKey", "Team API key"], ["displayName", "Display name"], ["launchPrompt", "Launch prompt"], ["projects", "Project mappings"],
    ]);
    expect(before.fields[3]).toMatchObject({ type: "text", placeholder: "Octomerge", maxLength: 40 });

    const saved = await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: { ...r5dValues, displayName: "Acme Agents" } });
    expect(saved.status).toBe(200);
    expect(saved.data.plugin).toMatchObject({ name: "Acme Agents", values: { displayName: "Acme Agents" }, description: expect.stringMatching(/^Implement issues with Acme Agents /) });
    expect(saved.data.plugin.fields[0].label).toBe("Acme Agents base URL");
    // Owners see it read-only; members' browsers read the name with the other public settings.
    expect(await r5dOf(owner)).toMatchObject({ name: "Acme Agents", values: { displayName: "Acme Agents" } });
    expect((await request(member, "plugins")).data.plugins[0].values).toMatchObject({ baseUrl: r5dValues.baseUrl, team: "acme", displayName: "Acme Agents" });
    // Another workspace keeps its own name.
    expect(await r5dOf(outsider, "second")).toMatchObject({ name: "Octomerge", values: { displayName: "" } });

    expect(await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: { displayName: "x".repeat(41) } }))
      .toEqual({ status: 400, data: { error: "Display name: at most 40 characters" } });
    expect(await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: { displayName: 7 } }))
      .toEqual({ status: 400, data: { error: "Invalid plugin field" } });
    expect((await r5dOf(administrator)).name).toBe("Acme Agents");
    const cleared = await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: { displayName: "" } });
    expect(cleared.data.plugin).toMatchObject({ name: "Octomerge", values: { displayName: "" } });
  });

  test("owners see the configuration read-only; members and API keys cannot manage it, and keys read its public settings", async () => {
    await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: r5dValues });
    const read = await request(owner, "workspaces/test/plugins");
    expect(read.status).toBe(200);
    expect(plugin(read.data, "r5d")).toMatchObject({ enabled: true, values: { team: "acme" }, hasSecrets: { apiKey: true } });
    expect(await request(owner, "workspaces/test/plugins/r5d", "PUT", { enabled: false, values: {} })).toEqual({ status: 403, data: { error: "Workspace administrator required to change plugins" } });
    expect((await request(owner, "workspaces/test/plugins/github/poll", "POST", {})).status).toBe(403);
    for (const [method, path] of [["GET", "workspaces/test/plugins"], ["PUT", "workspaces/test/plugins/r5d"]] as const)
      expect((await request(member, path, method, method === "GET" ? undefined : { enabled: false, values: {} })).status).toBe(403);
    expect(plugin((await request(owner, "workspaces/test/plugins")).data, "r5d").enabled).toBe(true);
    const key = (user: User, scopes: string[]) => {
      const value = `tlk_${randomBytes(32).toString("base64url")}`;
      app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
        .run(randomUUID(), user.id, createHash("sha256").update(value).digest("hex"), "Local test", value.slice(0, 12), JSON.stringify(scopes), timestamp, "2099-01-01T00:00:00.000Z");
      return value;
    };
    const token = key(administrator, ["read", "write"]);
    for (const method of ["GET", "PUT"]) {
      const response = await app.request(`/api/workspaces/test/plugins${method === "PUT" ? "/r5d" : ""}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        ...(method === "PUT" ? { body: JSON.stringify({ enabled: false, values: {} }) } : {}) });
      expect(response.status).toBe(403);
    }
    // Keys read what members' browsers read, for the CLI's plugin commands: the selected
    // workspace's enabled plugins and public settings, with read scope alone.
    const members = (await request(member, "plugins")).data;
    const publicSettings = (bearer: string, workspace: string, method = "GET") => app.request("/api/plugins", { method, headers: { Authorization: `Bearer ${bearer}`, "X-Workspace-Slug": workspace } });
    for (const bearer of [token, key(member, ["read"])]) {
      const response = await publicSettings(bearer, "test");
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(members);
    }
    expect(members.plugins.map((item: { id: string }) => item.id)).toEqual(["r5d"]);
    expect(JSON.stringify(members)).not.toContain(r5dValues.apiKey);
    expect((await publicSettings(key(outsider, ["read"]), "test")).status).toBe(404);
    expect((await publicSettings(token, "test", "POST")).status).toBe(403);
  });

  test("instance administrators can configure any workspace, but GitHub automation needs a member's access", async () => {
    expect((await request(root, "workspaces/second/plugins/r5d", "PUT", { enabled: true, values: r5dValues })).status).toBe(200);
    expect(plugin((await request(outsider, "workspaces/second/plugins")).data, "r5d").enabled).toBe(true);
    const github = { enabled: true, values: { token: "github-fixture-token", projects: [{ projectId: "p2", repository: "acme/two" }] } };
    expect(await request(root, "workspaces/second/plugins/github", "PUT", github)).toEqual({ status: 400, data: { error: "GitHub automation actor needs explicit Full workspace/project access" } });
    const saved = await request(outsider, "workspaces/second/plugins/github", "PUT", github);
    expect(saved.status).toBe(200);
    expect(saved.data.plugin).toMatchObject({ enabled: true, values: { projects: [{ projectId: "p2", repository: "acme/two" }] }, hasSecrets: { token: true } });
    expect(app.db.query("SELECT workspaceId,value FROM workspace_plugin_state WHERE pluginId='github' AND key='actorId'").all()).toEqual([{ workspaceId: "second", value: JSON.stringify(outsider.id) }]);
  });

  test("GitHub automation follows the workspace administrator who saved it", async () => {
    const saved = await request(administrator, "workspaces/test/plugins/github", "PUT", { enabled: true, values: { token: "github-fixture-token", projects: [] } });
    expect(saved.status).toBe(200);
    // Polling with no mappings makes no GitHub request.
    expect(await request(administrator, "workspaces/test/plugins/github/poll", "POST", {})).toEqual({ status: 200, data: { ok: true } });
    // Another administrator must save first to take over the automation.
    expect(await request(root, "workspaces/test/plugins/github/poll", "POST", {})).toEqual({ status: 400, data: { error: "Save the GitHub settings to bind automation to your account first" } });
    expect((await request(administrator, "workspaces/test/plugins/github", "PUT", { enabled: true, values: { projects: [{ projectId: "p1", repository: "acme/one" }] } })).status).toBe(200);
    // A demoted administrator can no longer change or drive it, and automation stops acting as them.
    join_("default", administrator, "member");
    expect((await request(administrator, "workspaces/test/plugins/github/poll", "POST", {})).status).toBe(403);
    await expect(app.plugins.poll("default", "github", administrator)).rejects.toThrow("GitHub automation requires a current workspace administrator");
  });
});

describe("plugins enabled for selected members", () => {
  const ids = (data: { plugins: { id: string }[] }) => data.plugins.map((item) => item.id);
  const github = { token: "github-fixture-token", projects: [] };

  test("only the selected members get the plugin: its settings, links, routes and badges", async () => {
    const saved = await request(administrator, "workspaces/test/plugins/r5d", "PUT", { enabled: true, values: r5dValues, members: { scope: "selected", userIds: [member.id] } });
    expect(saved.status).toBe(200);
    expect(saved.data.plugin).toMatchObject({ enabled: true, members: { scope: "selected", userIds: [member.id] }, status: { state: "running" } });
    // Owners read the selection with the rest of the configuration.
    expect(plugin((await request(owner, "workspaces/test/plugins")).data, "r5d").members).toEqual({ scope: "selected", userIds: [member.id] });
    // Browsers and the CLI read the plugin only for the selected member, not for the
    // administrator who saved it nor for instance administrators.
    expect(ids((await request(member, "plugins")).data)).toEqual(["r5d"]);
    for (const user of [administrator, owner, root]) expect(ids((await request(user, "plugins")).data)).toEqual([]);

    const created = await request(administrator, "issues", "POST", { body: "# Linked work", projectId: "p1" });
    expect(created.status).toBe(200);
    const issueId = created.data.issue.id as string;
    expect(await request(member, `issues/${issueId}/r5d-links`)).toEqual({ status: 200, data: { links: [], r5d: { baseUrl: r5dValues.baseUrl, team: "acme" } } });
    const refused = { status: 400, data: { error: "The Octomerge plugin is not enabled for you in this workspace. A workspace administrator can enable it for you under Workspace settings → Plugins." } };
    expect(await request(administrator, `issues/${issueId}/r5d-links`)).toEqual(refused);
    expect(await request(administrator, `issues/${issueId}/r5d-links`, "POST", { url: "https://r5d.example/t/acme/s/a" })).toEqual(refused);
    expect(await request(administrator, `issues/${issueId}/r5d-links`, "DELETE", { url: "https://r5d.example/t/acme/s/a" })).toEqual(refused);

    // GitHub for everyone but the administrator: its pull-request badge too.
    expect((await request(administrator, "workspaces/test/plugins/github", "PUT", { enabled: true, values: github, members: { scope: "selected", userIds: [member.id, owner.id] } })).status).toBe(200);
    app.db.query("INSERT INTO plugin_links VALUES ('github',?,'pull:7','Fix it','https://github.com/acme/one/pull/7','Open','info')").run(issueId);
    const badges = async (user: User) => ((await request(user, `issues/${issueId}`)).data.issue.externalLinks as { pluginId: string }[]).map((link) => link.pluginId);
    expect(await badges(member)).toEqual(["github"]);
    expect(await badges(owner)).toEqual(["github"]);
    expect(await badges(administrator)).toEqual([]);
    const batch = async (user: User) => (await request(user, `issues/external-links?ids=${issueId}`)).data.links[issueId].map((link: { pluginId: string }) => link.pluginId);
    expect(await batch(owner)).toEqual(["github"]);
    expect(await batch(administrator)).toEqual([]);
    expect(ids((await request(owner, "plugins")).data)).toEqual(["github"]);
    expect(ids((await request(member, "plugins")).data)).toEqual(["r5d", "github"]);
  });

  test("a save without members keeps the selection; every member clears it; only the workspace's members can be selected", async () => {
    const put = (members?: unknown, user = administrator, workspace = "test") =>
      request(user, `workspaces/${workspace}/plugins/github`, "PUT", { enabled: true, values: github, ...(members === undefined ? {} : { members }) });
    expect((await put({ scope: "selected", userIds: [owner.id, member.id] })).data.plugin.members).toEqual({ scope: "selected", userIds: [owner.id, member.id].sort() });
    expect((await put()).data.plugin.members).toEqual({ scope: "selected", userIds: [owner.id, member.id].sort() });
    expect(await put({ scope: "selected", userIds: [outsider.id] })).toEqual({ status: 400, data: { error: "Unknown workspace member" } });
    expect(await put({ scope: "selected", userIds: ["nobody"] })).toEqual({ status: 400, data: { error: "Unknown workspace member" } });
    expect(await put({ scope: "all", userIds: [member.id] })).toEqual({ status: 400, data: { error: "Invalid plugin members" } });
    expect(await put({ scope: "selected" })).toEqual({ status: 400, data: { error: "Invalid plugin members" } });
    // Owners cannot change it; members cannot read it.
    expect((await put({ scope: "all", userIds: [] }, owner)).status).toBe(403);
    expect((await request(member, "workspaces/test/plugins")).status).toBe(403);
    expect(plugin((await request(owner, "workspaces/test/plugins")).data, "github").members).toEqual({ scope: "selected", userIds: [owner.id, member.id].sort() });
    // Selecting no one hides the plugin from everyone; its workspace setting stays enabled.
    expect((await put({ scope: "selected", userIds: [] })).data.plugin).toMatchObject({ enabled: true, members: { scope: "selected", userIds: [] }, status: { state: "running" } });
    for (const user of [administrator, owner, member]) expect(ids((await request(user, "plugins")).data)).toEqual([]);
    expect((await put({ scope: "all", userIds: [] })).data.plugin.members).toEqual({ scope: "all", userIds: [] });
    for (const user of [administrator, owner, member]) expect(ids((await request(user, "plugins")).data)).toEqual(["github"]);
    expect(app.db.query("SELECT COUNT(*) AS count FROM workspace_plugin_members").get()).toEqual({ count: 0 });
  });

  test("leaving the workspace ends a member's selection, so an invitation back does not restore it", async () => {
    await request(administrator, "workspaces/test/plugins/github", "PUT", { enabled: true, values: github, members: { scope: "selected", userIds: [member.id, owner.id] } });
    expect((await request(administrator, `workspaces/test/members/${member.id}`, "DELETE")).status).toBe(200);
    expect(plugin((await request(administrator, "workspaces/test/plugins")).data, "github").members).toEqual({ scope: "selected", userIds: [owner.id] });
    join_("default", member, "member");
    expect(ids((await request(member, "plugins")).data)).toEqual([]);
    expect(ids((await request(owner, "plugins")).data)).toEqual(["github"]);
  });
});

describe("migration 36", () => {
  test("moves instance-wide plugins to the workspaces that used them, keeping credentials and state", async () => {
    const data = mkdtempSync(join(tmpdir(), "threadline-plugin-migration-"));
    try {
      let db = openDatabase(join(data, "app.sqlite"), 35);
      db.exec(`INSERT INTO users(id,name,email,role,createdAt) VALUES ('actor','Actor','actor@test.invalid','admin','${timestamp}');
        INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES ('second','second','Second','hidden','${timestamp}'),('third','third','Third','hidden','${timestamp}'),('unused','unused','Unused','hidden','${timestamp}');
        INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second','actor','admin','full');
        INSERT INTO projects (id,slug,name,description,createdAt,workspaceId) VALUES ('pd','one','One','','${timestamp}','default'),('ps','two','Two','','${timestamp}','second');`);
      for (const [number, workspaceId] of [[1, "default"], [1, "second"], [1, "third"]] as const)
        db.query("INSERT INTO issues(number,title,body,status,priority,labels,authorId,createdAt,updatedAt,workspaceId) VALUES (?,'Issue','# Issue','todo','normal','[]','actor',?,?,?)").run(number, timestamp, timestamp, workspaceId);
      const issue = (workspaceId: string) => String((db.query("SELECT id FROM issues WHERE workspaceId=?").get(workspaceId) as { id: number }).id);
      const [inDefault, inSecond, inThird] = [issue("default"), issue("second"), issue("third")];
      const r5d = { baseUrl: "https://r5d.dev", team: "acme", launchPrompt: "Implement {url}", projects: [{ projectId: "pd", remote: "https://github.com/acme/one.git", defaultBranch: "main" }] };
      const github = { projects: [{ projectId: "pd", repository: "acme/one" }, { projectId: "ps", repository: "acme/two" }] };
      const insert = db.query("INSERT INTO plugin_settings VALUES (?,?,?,?)");
      insert.run("r5d", 1, JSON.stringify(r5d), '{"apiKey":"encrypted-r5d-key"}');
      insert.run("github", 1, JSON.stringify(github), '{"token":"encrypted-github-token"}');
      insert.run("retired", 0, "{}", "{}");
      const state: [string, string, unknown][] = [
        ["r5d", "feed", { cursor: "7", sessions: {}, seen: [], reviews: {} }],
        ["r5d", `manual:${inDefault}`, [{ url: "https://r5d.dev/t/acme/s/a", kind: "session" }]],
        // A binding in Third makes it an r5d workspace; an emptied one in Second does not.
        ["r5d", `manual:${inThird}`, [{ url: "https://r5d.dev/t/acme/s/b", kind: "session" }]],
        ["r5d", `manual:${inSecond}`, []],
        ["github", "actorId", "actor"],
        ["github", "mappingStarts", { "pd:acme/one": "2026-01-02T00:00:00.000Z", "ps:acme/two": "2026-01-03T00:00:00.000Z" }],
        ["github", "merge:pd:acme/one:11", { mergedAt: timestamp }],
        ["github", "merge:ps:acme/two:12", { mergedAt: timestamp }],
        ["github", "merge:gone:acme/old:13", { mergedAt: timestamp }],
        ["github", `pullUpdated:${inDefault}:11`, timestamp],
        ["github", `pullUpdated:${inSecond}:12`, timestamp],
      ];
      for (const [pluginId, key, value] of state) db.query("INSERT INTO plugin_state VALUES (?,?,?)").run(pluginId, key, JSON.stringify(value));
      db.query("INSERT INTO plugin_links VALUES ('github',?,'pull:12','Open PR #12','https://github.com/acme/two/pull/12','Open','info')").run(inSecond);
      db.close();

      db = openDatabase(join(data, "app.sqlite"));
      const settings = () => db.query("SELECT workspaceId,pluginId,enabled,value,secrets FROM workspace_plugin_settings ORDER BY pluginId,workspaceId").all();
      expect(settings()).toEqual([
        { workspaceId: "default", pluginId: "github", enabled: 1, value: JSON.stringify({ projects: [github.projects[0]] }), secrets: '{"token":"encrypted-github-token"}' },
        { workspaceId: "second", pluginId: "github", enabled: 1, value: JSON.stringify({ projects: [github.projects[1]] }), secrets: '{"token":"encrypted-github-token"}' },
        { workspaceId: "default", pluginId: "r5d", enabled: 1, value: JSON.stringify(r5d), secrets: '{"apiKey":"encrypted-r5d-key"}' },
        { workspaceId: "third", pluginId: "r5d", enabled: 1, value: JSON.stringify({ ...r5d, projects: [] }), secrets: '{"apiKey":"encrypted-r5d-key"}' },
        { workspaceId: "default", pluginId: "retired", enabled: 0, value: "{}", secrets: "{}" },
      ]);
      const sorted = <T,>(rows: T[]) => rows.map((row) => JSON.stringify(row)).sort().map((row) => JSON.parse(row) as T);
      const owners = (db.query("SELECT workspaceId,pluginId,key,value FROM workspace_plugin_state").all() as { workspaceId: string; pluginId: string; key: string; value: string }[])
        .map((row) => [row.pluginId, row.key, row.workspaceId, JSON.parse(row.value)]);
      expect(sorted(owners)).toEqual(sorted([
        ["github", "actorId", "default", "actor"],
        ["github", "actorId", "second", "actor"],
        ["github", "mappingStarts", "default", { "pd:acme/one": "2026-01-02T00:00:00.000Z" }],
        ["github", "mappingStarts", "second", { "ps:acme/two": "2026-01-03T00:00:00.000Z" }],
        ["github", "merge:gone:acme/old:13", "default", { mergedAt: timestamp }],
        ["github", "merge:pd:acme/one:11", "default", { mergedAt: timestamp }],
        ["github", "merge:ps:acme/two:12", "second", { mergedAt: timestamp }],
        ["github", `pullUpdated:${inDefault}:11`, "default", timestamp],
        ["github", `pullUpdated:${inSecond}:12`, "second", timestamp],
        ["r5d", "feed", "default", state[0]![2]],
        ["r5d", "feed", "third", state[0]![2]],
        ["r5d", `manual:${inDefault}`, "default", state[1]![2]],
        ["r5d", `manual:${inSecond}`, "second", []],
        ["r5d", `manual:${inThird}`, "third", state[2]![2]],
      ]));
      expect(db.query("SELECT name FROM sqlite_schema WHERE name IN ('plugin_settings','plugin_state')").all()).toEqual([]);
      expect(db.query("SELECT pluginId,issueId,externalId FROM plugin_links").all()).toEqual([{ pluginId: "github", issueId: Number(inSecond), externalId: "pull:12" }]);
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
      const migrated = settings();
      db.close();
      db = openDatabase(join(data, "app.sqlite"));
      expect(settings()).toEqual(migrated);
      db.close();
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });
});

describe("migration 41", () => {
  test("keeps every plugin for all members, and selections end with membership", () => {
    const data = mkdtempSync(join(tmpdir(), "threadline-plugin-members-migration-"));
    try {
      let db = openDatabase(join(data, "app.sqlite"), 40);
      db.exec(`INSERT INTO users(id,name,email,role,createdAt) VALUES ('a','A','a@test.invalid','member','${timestamp}'),('b','B','b@test.invalid','member','${timestamp}');
        INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default','a','admin','full'),('default','b','member','full');
        INSERT INTO workspace_plugin_settings VALUES ('default','r5d',1,'{"team":"acme"}','{"apiKey":"encrypted"}'),('default','github',0,'{}','{}');`);
      const before = db.query("SELECT * FROM workspace_plugin_settings ORDER BY pluginId").all();
      db.close();

      db = openDatabase(join(data, "app.sqlite"));
      expect(db.query("SELECT * FROM workspace_plugin_settings ORDER BY pluginId").all())
        .toEqual((before as Record<string, unknown>[]).map((row) => ({ ...row, memberScope: "all" })));
      expect(db.query("SELECT version FROM migrations WHERE version=41").get()).toEqual({ version: 41 });
      db.exec("UPDATE workspace_plugin_settings SET memberScope='selected' WHERE pluginId='r5d'");
      db.exec("INSERT INTO workspace_plugin_members VALUES ('default','r5d','a'),('default','r5d','b')");
      // Only members of the plugin's workspace, of a configured plugin, can be selected.
      expect(() => db.exec("INSERT INTO workspace_plugin_members VALUES ('default','r5d','nobody')")).toThrow("FOREIGN KEY constraint failed");
      expect(() => db.exec("INSERT INTO workspace_plugin_members VALUES ('default','unconfigured','a')")).toThrow("FOREIGN KEY constraint failed");
      expect(() => db.exec("UPDATE workspace_plugin_settings SET memberScope='some' WHERE pluginId='r5d'")).toThrow("CHECK constraint failed");
      db.exec("DELETE FROM workspace_members WHERE workspaceId='default' AND userId='b'");
      expect(db.query("SELECT workspaceId,pluginId,userId FROM workspace_plugin_members").all()).toEqual([{ workspaceId: "default", pluginId: "r5d", userId: "a" }]);
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
      db.close();
      // Reopening runs nothing again.
      db = openDatabase(join(data, "app.sqlite"));
      expect(db.query("SELECT pluginId,memberScope FROM workspace_plugin_settings ORDER BY pluginId").all()).toEqual([{ pluginId: "github", memberScope: "all" }, { pluginId: "r5d", memberScope: "selected" }]);
      db.close();
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });
});
