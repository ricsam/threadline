import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createCipheriv, randomBytes } from "node:crypto";
import type { ExternalLink, R5dManualLink } from "../../shared/plugins";
import type { User } from "../../shared/types";
import { PluginError, PluginService, type PluginContext, type PluginDefinition, type PluginMcpTool } from "./index";
import { r5dPlugin } from "./r5d";

// Local-only coverage; no network tasks or real plugin credentials. The r5d
// definition keeps only the settings needed for feed-derived read contexts.
const definitions: PluginDefinition[] = [
  { id: "github", name: "github", description: "Local fixture", fields: [], defaults: {} },
  {
    id: "r5d", name: "r5d", description: "Local fixture", defaults: {},
    fields: [
      { name: "baseUrl", label: "URL", type: "url" },
      { name: "team", label: "Team", type: "text" },
      { name: "apiKey", label: "Key", type: "secret" },
    ],
  },
];
const administrator: User = { id: "u1", name: "Workspace administrator", email: "u1@example.test", role: "member", createdAt: "2026-01-01T00:00:00.000Z" };
let db: Database;
let service: PluginService;
const pullUrl = "https://github.com/ricsam/example/pull/42";
const branchUrl = "https://r5d.dev/t/example/github.com/ricsam/example/tree/issue/42";
const sessionUrl = "https://r5d.dev/t/example/s/abc";
const github: ExternalLink = {
  pluginId: "github", externalId: "pull:123", title: "Open PR #42",
  url: pullUrl, status: "Open", tone: "info",
};
const review: ExternalLink = {
  pluginId: "r5d", externalId: `review:${pullUrl}`, title: "Implement the issue",
  url: pullUrl, status: "Open", tone: "info",
};
const branch: ExternalLink = {
  pluginId: "r5d", externalId: `branch:${branchUrl}`, title: "issue/42",
  url: branchUrl, status: "Completed", tone: "success",
  // The fixture definition has no Display name: its badges name it by its name.
  r5d: { kind: "branch", serviceName: "r5d", sessions: [{
    id: "abc", title: "Implementation session", url: sessionUrl,
    status: "Completed", tone: "success", parentSessionId: null,
  }] },
};
function put(link: ExternalLink, issueId = "1") {
  db.query("INSERT INTO plugin_links VALUES (?,?,?,?,?,?,?)")
    .run(link.pluginId, issueId, link.externalId, link.title, link.url, link.status, link.tone);
}
// Seed before the first links() read. Production polls update the feed through
// PluginContext.set(), which invalidates the service's parsed/derived caches.
function seedR5d(reviews: ExternalLink[] = [review], issueId = "1") {
  const feed = {
    cursor: "1", seen: [],
    sessions: { abc: {
      id: "abc", name: "Implementation session", branchName: "issue/42",
      status: "completed", statusVersion: 1, parentSessionId: null,
      links: { session: sessionUrl, branch: branchUrl },
    } },
    reviews: Object.fromEntries(reviews.map((link) => [link.url, {
      sessionIds: ["abc"], title: link.title, status: "open",
    }])),
  };
  db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d','feed',?)").run(JSON.stringify(feed));
  db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d',?,?)")
    .run(`manual:${issueId}`, JSON.stringify([{ url: branchUrl, kind: "branch" }]));
}
const restart = async (options: Partial<ConstructorParameters<typeof PluginService>[1]> = {}) => {
  await service.close();
  service = new PluginService(db, { key: Buffer.alloc(32), baseUrl: "http://localhost", allowInsecureLocalhost: false, plugins: definitions, ...options });
};
beforeEach(() => {
  db = new Database(":memory:");
  // Two workspaces with equal display numbers: ws!1 is issue 1, other!1 is issue 3.
  // Both plugins are enabled in ws (w1) only.
  db.exec(`
    CREATE TABLE workspaces (id TEXT, slug TEXT);
    CREATE TABLE workspace_members (workspaceId TEXT, userId TEXT, role TEXT);
    CREATE TABLE projects (id TEXT, workspaceId TEXT);
    CREATE TABLE issues (id INTEGER, workspaceId TEXT, number INTEGER);
    CREATE TABLE workspace_plugin_settings (workspaceId TEXT, pluginId TEXT, enabled INTEGER, value TEXT, secrets TEXT, memberScope TEXT NOT NULL DEFAULT 'all', PRIMARY KEY(workspaceId,pluginId));
    CREATE TABLE workspace_plugin_members (workspaceId TEXT, pluginId TEXT, userId TEXT, PRIMARY KEY(workspaceId,pluginId,userId));
    CREATE TABLE workspace_plugin_state (workspaceId TEXT, pluginId TEXT, key TEXT, value TEXT, PRIMARY KEY(workspaceId,pluginId,key));
    CREATE TABLE plugin_links (pluginId TEXT, issueId TEXT, externalId TEXT, title TEXT, url TEXT, status TEXT, tone TEXT, PRIMARY KEY(pluginId,issueId,externalId));
    INSERT INTO workspaces VALUES ('w1','ws'),('w2','other');
    INSERT INTO projects VALUES ('p1','w1'),('p2','w2');
    INSERT INTO issues VALUES (1,'w1',1),(2,'w1',2),(3,'w2',1);
    INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w1','github',1,'{}','{}'),
      ('w1','r5d',1,'{"baseUrl":"https://r5d.dev","team":"example"}','{"apiKey":"unused-fixture-key"}');
  `);
  service = new PluginService(db, {
    key: Buffer.alloc(32), baseUrl: "http://localhost", allowInsecureLocalhost: false, plugins: definitions,
  });
});
afterEach(async () => { await service.close(); db.close(); });

describe("PluginService external PR links", () => {
  test("shows one GitHub badge plus the branch without deleting either provider's records", () => {
    seedR5d(); put(github);
    const saved = db.query("SELECT * FROM workspace_plugin_state ORDER BY key").all();
    expect(service.links("1", administrator)).toEqual([github, branch]);
    expect(db.query("SELECT COUNT(*) AS count FROM plugin_links").get()).toEqual({ count: 1 });
    expect(db.query("SELECT * FROM workspace_plugin_state ORDER BY key").all()).toEqual(saved);
    expect(service.links("1", administrator)).toEqual([github, branch]);
  });

  test("prefers GitHub's complete status metadata over conflicting r5d state", () => {
    seedR5d();
    for (const status of ["Draft", "Closed", "Merged"] as const) {
      db.exec("DELETE FROM plugin_links");
      const link: ExternalLink = { ...github, status, title: `${status} PR #42`, tone: status === "Merged" ? "success" : "neutral" };
      put(link);
      expect(service.links("1", administrator)).toEqual([link, branch]);
    }
  });

  test("matches repository case and an optional trailing slash", () => {
    put(github);
    seedR5d([{ ...review, url: "https://GitHub.com/Ricsam/Example/pull/42/" }]);
    expect(service.links("1", administrator)).toEqual([github, branch]);
  });

  test("preserves distinct PRs, repositories, sessions, and non-GitHub reviews", () => {
    put(github);
    const otherLinks = [
      "https://github.com/ricsam/example/pull/43",
      "https://github.com/ricsam/other/pull/42",
      "https://git.example/ricsam/example/pull/42",
      "https://github.example/ricsam/example/pull/42",
    ].map((url) => ({ ...review, externalId: `review:${url}`, url }));
    seedR5d([review, ...otherLinks]);
    expect(service.links("1", administrator)).toHaveLength(6);
    for (const link of [github, branch, ...otherLinks]) expect(service.links("1", administrator)).toContainEqual(link);
  });

  test("retains r5d-only links and never matches another issue's GitHub link", () => {
    seedR5d(); put(github, "2");
    expect(service.links("1", administrator)).toEqual([branch, review]);
    expect(service.links("2", administrator)).toEqual([github]);
  });

  test("falls back when GitHub is disabled and restores its priority when re-enabled", () => {
    put(github); seedR5d();
    db.exec("UPDATE workspace_plugin_settings SET enabled=0 WHERE pluginId='github'");
    expect(service.links("1", administrator)).toEqual([branch, review]);
    db.exec("UPDATE workspace_plugin_settings SET enabled=1 WHERE pluginId='github'");
    expect(service.links("1", administrator)).toEqual([github, branch]);
    db.exec("UPDATE workspace_plugin_settings SET enabled=0 WHERE pluginId='r5d'");
    expect(service.links("1", administrator)).toEqual([github]);
  });

  test("unregistered plugins cannot suppress a visible r5d link", async () => {
    await restart({ plugins: definitions.filter((plugin) => plugin.id === "r5d") });
    put(github); seedR5d();
    expect(service.links("1", administrator)).toEqual([branch, review]);
  });
});

describe("r5d session and branch associations", () => {
  const team = "https://r5d.dev/t/example";
  const mainUrl = `${team}/github.com/ricsam/example/tree/main`;
  const otherUrl = `${team}/github.com/ricsam/example/tree/issue/1`;
  type Fixture = { id: string; name: string; branch: string; parent?: string; status?: string; launch?: object; workItems?: unknown[] };
  const feedSession = (session: Fixture) => ({
    id: session.id, name: session.name, branchName: session.branch === mainUrl ? "main" : "issue/1",
    status: session.status ?? "running", statusVersion: 1, parentSessionId: session.parent ?? null,
    launch: session.launch ?? null, workItems: session.workItems ?? [],
    links: { session: `${team}/s/${session.id}`, branch: session.branch },
  });
  const feed = (sessions: Fixture[]) => ({ cursor: "1", seen: [], reviews: {}, sessions: Object.fromEntries(sessions.map((session) => [session.id, feedSession(session)])) });
  function seed(sessions: Fixture[], manual: { url: string; kind: "session" | "branch" }[] = []) {
    db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d','feed',?)").run(JSON.stringify(feed(sessions)));
    if (manual.length) db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d','manual:1',?)").run(JSON.stringify(manual));
  }
  const badges = (links: ExternalLink[]) => links.map((link) => [link.externalId, link.r5d?.kind, link.r5d?.sessions.map((session) => session.id)]);

  test("a session link shows that session and its sub-sessions, not the rest of its branch", () => {
    seed([
      { id: "a", name: "Agent on main", branch: mainUrl },
      { id: "a1", name: "Its sub-agent", branch: otherUrl, parent: "a", status: "completed" },
      { id: "b", name: "Unrelated session on main", branch: mainUrl, status: "waiting_for_input" },
    ], [{ url: `${team}/s/a`, kind: "session" }]);
    const links = service.links("1", administrator);
    expect(badges(links)).toEqual([["session:a", "session", ["a", "a1"]]]);
    expect(links[0]).toMatchObject({ title: "Agent on main", url: `${team}/s/a`, status: "Running", tone: "info" });
    expect(links[0]!.r5d!.sessions.map((session) => session.parentSessionId)).toEqual([null, "a"]);
  });

  test("work that a linked branch or linked parent already shows gets no badge of its own", async () => {
    seed([
      { id: "a", name: "Agent on main", branch: mainUrl },
      { id: "a1", name: "Its sub-agent elsewhere", branch: otherUrl, parent: "a" },
      { id: "b", name: "Other session on main", branch: mainUrl },
    ], [{ url: mainUrl, kind: "branch" }, { url: `${team}/s/a`, kind: "session" }, { url: `${team}/s/a1`, kind: "session" }]);
    // a is on the linked branch; its sub-agent works on another branch, so it keeps its own badge.
    expect(badges(service.links("1", administrator))).toEqual([[`branch:${mainUrl}`, "branch", ["a", "b"]], ["session:a1", "session", ["a1"]]]);
    db.exec("DELETE FROM workspace_plugin_state");
    await restart();
    seed([
      { id: "a", name: "Agent on main", branch: mainUrl },
      { id: "a1", name: "Its sub-agent elsewhere", branch: otherUrl, parent: "a" },
    ], [{ url: `${team}/s/a1`, kind: "session" }, { url: `${team}/s/a`, kind: "session" }]);
    expect(badges(service.links("1", administrator))).toEqual([["session:a", "session", ["a", "a1"]]]);
  });

  test("work items name issues by URL alone: a launch follows its branch, other sessions only themselves", () => {
    const issue = (number: number) => `http://localhost/w/ws/issues/${number}`;
    seed([
      // Launched for issue 1: later sessions on the launch's branch join its badge.
      { id: "l", name: "Launch", branch: otherUrl, launch: { status: "started" }, workItems: [{ url: issue(1), label: "ws!1", shortLabel: "!1", icon: "issue" }] },
      { id: "l2", name: "Follow-up on the branch", branch: otherUrl, status: "idle" },
      // An agent on main attached issue 2; unreadable and foreign items are skipped.
      { id: "m", name: "Agent on main", branch: mainUrl, workItems: ["not an item", { url: 5 }, { url: "https://elsewhere.example/w/ws/issues/2" }, { url: issue(2) }] },
      { id: "m1", name: "Its sub-agent", branch: mainUrl, parent: "m", workItems: [{ source: "threadline", id: "localhost#ws#2", kind: "issue", url: issue(2) }] },
      { id: "x", name: "Other session on main", branch: mainUrl },
    ]);
    expect(badges(service.links("1", administrator))).toEqual([[`branch:${otherUrl}`, "branch", ["l", "l2"]]]);
    expect(badges(service.links("2", administrator))).toEqual([["session:m", "session", ["m", "m1"]]]);
  });

  test("links by session ID with its canonical URL and removes it by ID after revocation", async () => {
    seed([{ id: "a", name: "Agent on main", branch: mainUrl }]);
    expect(() => service.changeR5dManualLink("w1", "1", { sessionId: "missing" }, false, administrator)).toThrow('not shared with the r5d team "example"');
    const linked: R5dManualLink[] = [{ url: `${team}/s/a`, kind: "session", title: "Agent on main", available: true }];
    expect(service.changeR5dManualLink("w1", "1", { sessionId: "a" }, false, administrator)).toEqual(linked);
    expect(service.changeR5dManualLink("w1", "1", { sessionId: "a" }, false, administrator)).toEqual(linked);
    expect(service.changeR5dManualLink("w1", "1", { url: `${team}/s/a` }, false, administrator)).toEqual(linked);
    db.query("UPDATE workspace_plugin_state SET value=? WHERE key='feed'").run(JSON.stringify(feed([])));
    await restart();
    expect(service.r5dManualLinks("w1", "1", administrator)).toEqual([{ url: `${team}/s/a`, kind: "session", title: "Unavailable r5d session", available: false }]);
    expect(service.changeR5dManualLink("w1", "1", { sessionId: "a" }, true, administrator)).toEqual([]);
  });

  test("waits briefly for a just-shared session to reach the feed", async () => {
    seed([]);
    await restart({ r5dShareWaitMs: 100 });
    let started = Date.now();
    await service.waitForR5dSession("w1", "a", administrator);
    expect(Date.now() - started).toBeGreaterThanOrEqual(90);
    // The feed task writes the share while a link waits, as a poll would.
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", Buffer.alloc(32), iv);
    const data = Buffer.concat([cipher.update("fixture", "utf8"), cipher.final()]);
    db.query("UPDATE workspace_plugin_settings SET secrets=? WHERE workspaceId='w1' AND pluginId='r5d'")
      .run(JSON.stringify({ apiKey: Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64") }));
    let share = () => {};
    const shared = new Promise<void>((resolve) => { share = resolve; });
    await restart({
      r5dShareWaitMs: 5000,
      plugins: definitions.map((plugin) => plugin.id !== "r5d" ? plugin : {
        ...plugin,
        async task(context) {
          await shared;
          context.set("feed", feed([{ id: "a", name: "Agent on main", branch: mainUrl }]));
        },
      }),
    });
    started = Date.now();
    setTimeout(share, 300);
    await service.waitForR5dSession("w1", "a", administrator);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(Date.now() - started).toBeLessThan(4000);
    expect(service.changeR5dManualLink("w1", "1", { sessionId: "a" }, false, administrator)).toHaveLength(1);
  });
});

describe("workspace-owned plugins", () => {
  const session = (id: string, urls: string[]) => ({
    id, name: `Session ${id}`, status: "running", statusVersion: 1, parentSessionId: null, launch: null,
    workItems: urls.map((url) => ({ url })), links: { session: `https://r5d.dev/t/example/s/${id}` },
  });

  test("a workspace's plugin sees only that workspace's issues, links and settings", () => {
    // ws's feed names ws!2 and other!1 (issue 3 of the other workspace); only ws!2 shows it.
    db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d','feed',?)").run(JSON.stringify({ cursor: "1", seen: [], reviews: {},
      sessions: { s: session("s", ["http://localhost/w/ws/issues/2", "http://localhost/w/other/issues/1"]) } }));
    expect(service.links("2", administrator).map((link) => link.externalId)).toEqual(["session:s"]);
    expect(service.links("3", administrator)).toEqual([]);
    // Another workspace's links stay hidden until that workspace enables the plugin.
    put(github, "3");
    expect(service.links("3", administrator)).toEqual([]);
    db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w2','github',1,'{}','{}')");
    expect(service.links("3", administrator)).toEqual([github]);
    expect(service.settings("w2").map((plugin) => [plugin.id, plugin.enabled, plugin.hasSecrets])).toEqual([["github", true, {}], ["r5d", false, { apiKey: false }]]);
    expect(service.settings("w1").map((plugin) => [plugin.id, plugin.enabled, plugin.hasSecrets])).toEqual([["github", true, {}], ["r5d", true, { apiKey: true }]]);
    // r5d manual links belong to the issue's own workspace and its plugin.
    expect(() => service.r5dManualLinks("w2", "3", administrator)).toThrow("Enable and configure the r5d plugin in this workspace's settings");
    expect(() => service.r5dManualLinks("w1", "3", administrator)).toThrow("Issue not found");
    expect(service.r5dService("w1", administrator)).toEqual({ baseUrl: "https://r5d.dev", team: "example" });
    expect(service.r5dService("w2", administrator)).toBeNull();
  });

  test("each workspace's r5d plugin follows its own team feed", async () => {
    db.exec(`INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w2','r5d',1,'{"baseUrl":"https://r5d.dev","team":"example"}','{"apiKey":"unused-fixture-key"}')`);
    for (const [workspaceId, id] of [["w1", "first"], ["w2", "second"]])
      db.query("INSERT INTO workspace_plugin_state VALUES (?,'r5d','feed',?)").run(workspaceId!, JSON.stringify({ cursor: "1", seen: [], reviews: {},
        sessions: { [id!]: session(id!, ["http://localhost/w/ws/issues/1", "http://localhost/w/other/issues/1"]) } }));
    await restart();
    expect(service.links("1", administrator).map((link) => link.externalId)).toEqual(["session:first"]);
    expect(service.links("3", administrator).map((link) => link.externalId)).toEqual(["session:second"]);
  });

  test("settings, secrets and project mappings are saved per workspace", async () => {
    const mapped: PluginDefinition = {
      id: "mapped", name: "Mapped", description: "Local fixture", defaults: { projects: [] },
      fields: [
        { name: "token", label: "Token", type: "secret", required: true },
        { name: "projects", label: "Projects", type: "project-table", columns: [{ name: "repository", label: "Repository", type: "text" }] },
      ],
    };
    await restart({ plugins: [...definitions, mapped] });
    const saved = await service.update("w2", "mapped", { enabled: true, values: { token: "workspace-token", projects: [{ projectId: "p2", repository: "acme/two" }] } }, administrator);
    expect(saved).toMatchObject({ id: "mapped", enabled: true, values: { projects: [{ projectId: "p2", repository: "acme/two" }] }, hasSecrets: { token: true }, status: { state: "running" } });
    // Another workspace's project is never a valid mapping.
    await expect(service.update("w2", "mapped", { enabled: true, values: { projects: [{ projectId: "p1", repository: "acme/one" }] } }, administrator)).rejects.toThrow("Invalid project mapping");
    await expect(service.update("w1", "mapped", { enabled: true, values: { token: "other-token", projects: [{ projectId: "p2", repository: "acme/two" }] } }, administrator)).rejects.toThrow("Invalid project mapping");
    expect(service.settings("w1").find((plugin) => plugin.id === "mapped")).toMatchObject({ enabled: false, values: { projects: [] }, hasSecrets: { token: false }, status: { state: "disabled" } });
    expect(service.settings("w2").find((plugin) => plugin.id === "mapped")).toMatchObject({ enabled: true, values: { projects: [{ projectId: "p2", repository: "acme/two" }] } });
    const stored = db.query("SELECT workspaceId,secrets FROM workspace_plugin_settings WHERE pluginId='mapped'").all() as { workspaceId: string; secrets: string }[];
    expect(stored.map((row) => row.workspaceId)).toEqual(["w2"]);
    expect(stored[0]!.secrets).not.toContain("workspace-token");
  });

  test("the authority check runs after the settings check, before anything changes", async () => {
    await expect(service.update("w1", "r5d", { enabled: false, values: {} }, administrator, () => { throw new PluginError("No longer a workspace administrator"); }))
      .rejects.toThrow("No longer a workspace administrator");
    expect(service.settings("w1").find((plugin) => plugin.id === "r5d")).toMatchObject({ enabled: true, status: { state: "running" } });
    expect(service.r5dService("w1", administrator)).toEqual({ baseUrl: "https://r5d.dev", team: "example" });
  });

  test("hooks observe only their own workspace's issues", async () => {
    const seen: string[] = [];
    db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w1','hooked',1,'{}','{}'),('w2','hooked',1,'{}','{}')");
    await restart({ plugins: [{ id: "hooked", name: "Hooked", description: "Local fixture", fields: [], defaults: {},
      hook(event, context) { seen.push(`${context.workspaceId}:${event.issueId}`); } }] });
    service.emit({ type: "issue.updated", issueId: "3", actorId: "u1" });
    service.emit({ type: "comment.created", issueId: "1", actorId: "u1" });
    service.emit({ type: "issue.updated", issueId: "404", actorId: "u1" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.sort()).toEqual(["w1:1", "w2:3"]);
  });

  test("a plugin's state, links and issue references never leave its workspace", async () => {
    let context!: PluginContext;
    db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w1','linker',1,'{}','{}')");
    await restart({ plugins: [{ id: "linker", name: "Linker", description: "Local fixture", fields: [], defaults: {},
      async task(value) {
        context = value;
        await new Promise<void>((done) => value.signal.addEventListener("abort", () => done(), { once: true }));
      } }] });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(context.workspaceId).toBe("w1");
    expect(context.resolveIssue("ws", "1")).toBe("1");
    expect(context.resolveIssue("other", "1")).toBeNull();
    const link = { externalId: "x", title: "Linked", url: "https://example.test/x", status: null, tone: "info" as const };
    context.putLink("1", link);
    context.putLink("3", link);
    expect(db.query("SELECT issueId FROM plugin_links WHERE pluginId='linker'").all()).toEqual([{ issueId: "1" }]);
    // The same plugin's links of another workspace's issue survive this workspace's removal.
    db.exec("INSERT INTO plugin_links VALUES ('linker','3','x','Other','https://example.test/x',NULL,'info')");
    context.removeLinks();
    expect(db.query("SELECT issueId FROM plugin_links WHERE pluginId='linker'").all()).toEqual([{ issueId: "3" }]);
    context.set("key", { value: 1 });
    expect(db.query("SELECT workspaceId,pluginId,key,value FROM workspace_plugin_state WHERE pluginId='linker'").all())
      .toEqual([{ workspaceId: "w1", pluginId: "linker", key: "key", value: '{"value":1}' }]);
  });

  test("changing one workspace's r5d team clears only that workspace's feed and links", async () => {
    db.exec(`INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w2','r5d',1,'{"baseUrl":"https://r5d.dev","team":"example"}','{"apiKey":"unused-fixture-key"}')`);
    for (const workspaceId of ["w1", "w2"]) db.query("INSERT INTO workspace_plugin_state VALUES (?,'r5d','feed','{}'),(?,'r5d','manual:1','[]')").run(workspaceId, workspaceId);
    put({ ...review, externalId: "old:1" }, "1");
    put({ ...review, externalId: "old:3" }, "3");
    await restart();
    await service.update("w1", "r5d", { enabled: true, values: { baseUrl: "https://r5d.dev", team: "renamed", apiKey: "new-key" } }, administrator);
    expect(db.query("SELECT workspaceId,key FROM workspace_plugin_state ORDER BY workspaceId,key").all()).toEqual([{ workspaceId: "w2", key: "feed" }, { workspaceId: "w2", key: "manual:1" }]);
    expect(db.query("SELECT issueId FROM plugin_links WHERE pluginId='r5d'").all()).toEqual([{ issueId: "3" }]);
    expect(service.r5dService("w1", administrator)).toEqual({ baseUrl: "https://r5d.dev", team: "renamed" });
    expect(service.r5dService("w2", administrator)).toEqual({ baseUrl: "https://r5d.dev", team: "example" });
  });
});

describe("the r5d service's display name", () => {
  const team = "https://r5d.dev/t/example";
  const topic = `${team}/github.com/ricsam/example/tree/topic`;
  // The real r5d definition, without its network check and feed task.
  const real = () => definitions.map((plugin) => plugin.id === "r5d" ? { ...r5dPlugin, check: undefined, task: undefined } : plugin);
  const r5dSettings = () => service.settings("w1").find((plugin) => plugin.id === "r5d")!;
  /** One unnamed session on an unnamed branch; issue 1 links the branch and a session that is gone. */
  async function seedUnnamed() {
    db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d','feed',?)").run(JSON.stringify({ cursor: "1", seen: [], reviews: {}, sessions: {
      a: { id: "a", status: "running", statusVersion: 1, parentSessionId: null, launch: null, workItems: [], links: { session: `${team}/s/a`, branch: topic } },
    } }));
    db.query("INSERT INTO workspace_plugin_state VALUES ('w1','r5d','manual:1',?)").run(JSON.stringify([{ url: topic, kind: "branch" }, { url: `${team}/s/gone`, kind: "session" }]));
    await restart({ plugins: real() });
  }
  const shown = () => service.links("1", administrator).map((link) => [link.title, link.r5d?.serviceName, link.r5d?.sessions.map((session) => session.title)]);

  test("is Octomerge until the workspace names it: settings, badges, titles and messages", async () => {
    await seedUnnamed();
    expect(r5dSettings()).toMatchObject({ id: "r5d", name: "Octomerge", description: expect.stringMatching(/^Implement issues with Octomerge and follow shared team sessions\. Sharing is chosen for each launch in Octomerge, not here\./) });
    expect(r5dSettings().fields.map((field) => field.label)).toEqual(["Octomerge base URL", "Team URL name", "Team API key", "Display name", "Launch prompt", "Project mappings"]);
    expect(r5dSettings().fields.find((field) => field.name === "displayName")).toMatchObject({ type: "text", placeholder: "Octomerge", maxLength: 40,
      description: "Optional, up to 40 characters. What this workspace calls the service in buttons, menus, dialogs, badges and messages, such as Implement with Octomerge. Blank shows Octomerge." });
    expect(r5dSettings().fields.find((field) => field.name === "launchPrompt")!.description).toContain("Use {url} for the issue URL; all other text stays literal. Blank keeps Octomerge's default message.");
    expect(r5dSettings().fields.find((field) => field.name === "apiKey")).toMatchObject({ type: "secret", required: true,
      description: "A team API key (otti_team_…) that a team administrator creates on the team's Integrations page in Octomerge. Older r5d_team_… keys work while Octomerge accepts them. Changing the base URL or team requires entering it again." });
    expect(shown()).toEqual([["Octomerge branch", "Octomerge", ["Octomerge session"]]]);
    expect(service.r5dManualLinks("w1", "1", administrator).map((link) => link.title)).toEqual(["Octomerge branch", "Unavailable Octomerge session"]);
    expect(() => service.changeR5dManualLink("w1", "1", { url: "https://elsewhere.example/t/example/s/a" }, false, administrator))
      .toThrow("Paste a shared session or branch URL from the configured Octomerge team, without credentials, a query or a fragment.");
    expect(() => service.changeR5dManualLink("w1", "1", { url: `${team}/s/unshared` }, false, administrator))
      .toThrow("This URL is not currently shared with the configured Octomerge team. Share the session or branch with that team, then retry after the feed updates.");
    // Agents link sessions by ID; Threadline CLI 0.9.0 recognizes this message, whatever the service's name.
    expect(() => service.changeR5dManualLink("w1", "1", { sessionId: "unshared" }, false, administrator))
      .toThrow('Session unshared is not shared with the Octomerge team "example". Share it read-only with that team in Octomerge, then link it again.');
  });

  test("a workspace's Display name renames the service everywhere it is shown, and blank restores Octomerge", async () => {
    await seedUnnamed();
    expect(shown()).toEqual([["Octomerge branch", "Octomerge", ["Octomerge session"]]]);
    const saved = await service.update("w1", "r5d", { enabled: true, values: { displayName: "  Acme \n Agents " } }, administrator);
    // Saved trimmed, shown on one line; the team, key and feed are unchanged.
    expect(saved).toMatchObject({ name: "Acme Agents", enabled: true, values: { baseUrl: "https://r5d.dev", team: "example", displayName: "Acme \n Agents" }, hasSecrets: { apiKey: true } });
    expect(saved.fields[0]!.label).toBe("Acme Agents base URL");
    expect(saved.fields.find((field) => field.name === "apiKey")!.description).toStartWith("A team API key (otti_team_…) that a team administrator creates on the team's Integrations page in Acme Agents. Older r5d_team_… keys work while Acme Agents accepts them.");
    expect(saved.description).toStartWith("Implement issues with Acme Agents and follow shared team sessions.");
    expect(service.publicSettings({ ...administrator, workspaceId: "w1" } as User).find((plugin) => plugin.id === "r5d"))
      .toEqual({ id: "r5d", values: { baseUrl: "https://r5d.dev", team: "example", displayName: "Acme \n Agents", launchPrompt: "", projects: [] } });
    // The same feed, read again: badges and fallback titles follow the new name.
    expect(shown()).toEqual([["Acme Agents branch", "Acme Agents", ["Acme Agents session"]]]);
    expect(service.r5dManualLinks("w1", "1", administrator).map((link) => link.title)).toEqual(["Acme Agents branch", "Unavailable Acme Agents session"]);
    expect(() => service.changeR5dManualLink("w1", "1", { url: `${team}/s/unshared` }, false, administrator)).toThrow("configured Acme Agents team");
    expect(() => service.changeR5dManualLink("w1", "1", { sessionId: "unshared" }, false, administrator))
      .toThrow('Session unshared is not shared with the Acme Agents team "example". Share it read-only with that team in Acme Agents, then link it again.');
    expect(service.r5dService("w1", administrator)).toEqual({ baseUrl: "https://r5d.dev", team: "example" });

    await expect(service.update("w1", "r5d", { enabled: true, values: { displayName: "x".repeat(41) } }, administrator)).rejects.toThrow("Display name: at most 40 characters");
    expect(r5dSettings().name).toBe("Acme Agents");
    await service.update("w1", "r5d", { enabled: false, values: {} }, administrator);
    expect(() => service.r5dManualLinks("w1", "1", administrator)).toThrow("Enable and configure the Acme Agents plugin in this workspace's settings to manage links");
    await service.update("w1", "r5d", { enabled: true, values: { displayName: "   " } }, administrator);
    expect(r5dSettings()).toMatchObject({ name: "Octomerge", values: { displayName: "" } });
    expect(shown()).toEqual([["Octomerge branch", "Octomerge", ["Octomerge session"]]]);
    // A workspace without settings starts from Octomerge's own service.
    expect(service.settings("w2").find((plugin) => plugin.id === "r5d")).toMatchObject({ name: "Octomerge", enabled: false, values: { baseUrl: "https://octomerge.dev", displayName: "" } });
    expect(() => service.r5dManualLinks("w2", "3", administrator)).toThrow("Enable and configure the Octomerge plugin in this workspace's settings to manage links");
  });
});

describe("plugins enabled for selected members", () => {
  const person = (id: string): User => ({ ...administrator, id, name: id, email: `${id}@example.test` });
  const [chosen, other] = [person("u2"), person("u3")];
  const inW1 = (user: User) => ({ ...user, workspaceId: "w1" }) as User;
  function select(pluginId: string, userIds: string[], workspaceId = "w1") {
    db.query("UPDATE workspace_plugin_settings SET memberScope='selected' WHERE workspaceId=? AND pluginId=?").run(workspaceId, pluginId);
    for (const userId of userIds) db.query("INSERT INTO workspace_plugin_members VALUES (?,?,?)").run(workspaceId, pluginId, userId);
  }
  beforeEach(() => db.exec("INSERT INTO workspace_members VALUES ('w1','u1','admin'),('w1','u2','member'),('w1','u3','member'),('w2','u4','member')"));

  test("links are for the members a plugin is enabled for; without GitHub, r5d's record of a PR shows instead", () => {
    seedR5d(); put(github);
    select("github", ["u2"]);
    expect(service.links("1", chosen)).toEqual([github, branch]);
    expect(service.links("1", other)).toEqual([branch, review]);
    select("r5d", ["u2"]);
    expect(service.links("1", chosen)).toEqual([github, branch]);
    expect(service.links("1", other)).toEqual([]);
    // Selecting no one hides a plugin from everyone; links stay stored for later.
    db.exec("DELETE FROM workspace_plugin_members");
    expect(service.links("1", chosen)).toEqual([]);
    expect(db.query("SELECT COUNT(*) AS count FROM plugin_links").get()).toEqual({ count: 1 });
  });

  test("public settings, manual links and the r5d service are for the selected members only", async () => {
    select("r5d", ["u2"]);
    expect(service.publicSettings(inW1(chosen)).map((plugin) => plugin.id)).toEqual(["github", "r5d"]);
    expect(service.publicSettings(inW1(other)).map((plugin) => plugin.id)).toEqual(["github"]);
    expect(service.r5dService("w1", chosen)).toEqual({ baseUrl: "https://r5d.dev", team: "example" });
    expect(service.r5dService("w1", other)).toBeNull();
    expect(service.r5dManualLinks("w1", "1", chosen)).toEqual([]);
    const refusal = "The r5d plugin is not enabled for you in this workspace. A workspace administrator can enable it for you under Workspace settings → Plugins.";
    expect(() => service.r5dManualLinks("w1", "1", other)).toThrow(refusal);
    expect(() => service.changeR5dManualLink("w1", "1", { url: sessionUrl }, false, other)).toThrow(refusal);
    expect(() => service.changeR5dManualLink("w1", "1", { sessionId: "abc" }, true, other)).toThrow(refusal);
    // A plugin that is off for the whole workspace still says so first.
    db.exec("UPDATE workspace_plugin_settings SET enabled=0 WHERE workspaceId='w1' AND pluginId='r5d'");
    expect(() => service.r5dManualLinks("w1", "1", chosen)).toThrow("Enable and configure the r5d plugin in this workspace's settings");
  });

  test("linking a session waits for its share only for someone who can link it", async () => {
    select("r5d", ["u2"]);
    await restart({ r5dShareWaitMs: 300 });
    let started = Date.now();
    await service.waitForR5dSession("w1", "unshared", other);
    expect(Date.now() - started).toBeLessThan(200);
    started = Date.now();
    await service.waitForR5dSession("w1", "unshared", chosen);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
  });

  test("settings save who gets a plugin, keep it when a save leaves it out, and accept only the workspace's members", async () => {
    const r5dOf = () => service.settings("w1").find((plugin) => plugin.id === "r5d")!;
    expect(r5dOf().members).toEqual({ scope: "all", userIds: [] });
    const save = (members?: unknown) => service.update("w1", "r5d", { enabled: true, values: {}, ...(members === undefined ? {} : { members }) }, administrator);
    expect((await save({ scope: "selected", userIds: ["u3", "u2"] })).members).toEqual({ scope: "selected", userIds: ["u2", "u3"] });
    expect((await save()).members).toEqual({ scope: "selected", userIds: ["u2", "u3"] });
    expect(service.publicSettings(inW1(administrator)).map((plugin) => plugin.id)).toEqual(["github"]);
    for (const members of [null, [], "all", { scope: "all" }, { scope: "some", userIds: [] }, { scope: "all", userIds: ["u2"] },
      { scope: "selected", userIds: ["u2", "u2"] }, { scope: "selected", userIds: [7] }, { scope: "selected", userIds: [""] },
      { scope: "selected", userIds: [], extra: true }, { scope: "selected", userIds: Array.from({ length: 1001 }, (_, i) => `u${i}`) }])
      await expect(save(members)).rejects.toThrow("Invalid plugin members");
    // u4 is a member of another workspace only.
    await expect(save({ scope: "selected", userIds: ["u4"] })).rejects.toThrow("Unknown workspace member");
    expect(r5dOf().members).toEqual({ scope: "selected", userIds: ["u2", "u3"] });
    expect((await save({ scope: "selected", userIds: [] })).members).toEqual({ scope: "selected", userIds: [] });
    expect((await save({ scope: "all", userIds: [] })).members).toEqual({ scope: "all", userIds: [] });
    expect(db.query("SELECT COUNT(*) AS count FROM workspace_plugin_members").get()).toEqual({ count: 0 });
    // Each workspace selects its own members.
    expect(service.settings("w2").find((plugin) => plugin.id === "r5d")!.members).toEqual({ scope: "all", userIds: [] });
  });

  test("a member who leaves during the settings check is not saved, and the plugin keeps running", async () => {
    let started = () => {}, release = () => {};
    const checking = new Promise<void>((resolve) => { started = resolve; });
    const checked = new Promise<void>((resolve) => { release = resolve; });
    db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w1','checked',1,'{}','{}')");
    await restart({ plugins: [...definitions, { id: "checked", name: "Checked", description: "Local fixture", fields: [], defaults: {}, check: () => { started(); return checked; } }] });
    const saving = service.update("w1", "checked", { enabled: true, values: {}, members: { scope: "selected", userIds: ["u2"] } }, administrator);
    await checking;
    db.exec("DELETE FROM workspace_members WHERE userId='u2'");
    release();
    await expect(saving).rejects.toThrow("Unknown workspace member");
    expect(service.settings("w1").find((plugin) => plugin.id === "checked")).toMatchObject({ enabled: true, members: { scope: "all", userIds: [] }, status: { state: "running" } });
    // The same save without the departed member goes through.
    expect(await service.update("w1", "checked", { enabled: true, values: {}, members: { scope: "selected", userIds: ["u3"] } }, administrator))
      .toMatchObject({ enabled: true, members: { scope: "selected", userIds: ["u3"] }, status: { state: "running" } });
  });
});

describe("plugin MCP contributions", () => {
  const tool = (name: string): PluginMcpTool => ({ name, description: "Local fixture", input: {}, write: false, run: async () => ({}) });
  // Like the real r5d plugin, the fixture names its tools otti_…, not after its ID (null: no prefix of its own).
  const withTools = (github: string[], r5d: string[], r5dPrefix: string | null = "otti") => [
    { ...definitions[0]!, mcpTools: github.map(tool), mcpInstructions: "GitHub fixture." },
    { ...definitions[1]!, mcpTools: r5d.map(tool), mcpToolPrefix: r5dPrefix ?? undefined, mcpInstructions: "r5d fixture." },
  ];
  const member = (id: string): Pick<User, "id" | "role"> => ({ id, role: "member" });

  test("offers the tools and instructions of plugins enabled in the caller's workspaces only", async () => {
    db.exec("INSERT INTO workspace_members VALUES ('w1','u1','member'),('w2','u2','admin')");
    await restart({ plugins: withTools(["github_pulls"], ["otti_links", "otti_link_add"]) });
    expect(service.mcp(member("u1"))).toMatchObject({ instructions: ["GitHub fixture.", "r5d fixture."], tools: [{ name: "github_pulls" }, { name: "otti_links" }, { name: "otti_link_add" }] });
    // Nothing is enabled in u2's workspace, and nonmembers get nothing.
    expect(service.mcp(member("u2"))).toEqual({ instructions: [], tools: [] });
    expect(service.mcp(member("nobody"))).toEqual({ instructions: [], tools: [] });
    // Instance administrators can enter every workspace.
    expect(service.mcp({ id: "root", role: "admin" }).tools.map((item) => item.name)).toEqual(["github_pulls", "otti_links", "otti_link_add"]);
    db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w2','r5d',1,'{}','{}')");
    expect(service.mcp(member("u2"))).toMatchObject({ instructions: ["r5d fixture."], tools: [{ name: "otti_links" }, { name: "otti_link_add" }] });
    db.exec("UPDATE workspace_plugin_settings SET enabled=0 WHERE pluginId='github'");
    expect(service.mcp(member("u1"))).toMatchObject({ instructions: ["r5d fixture."], tools: [{ name: "otti_links" }, { name: "otti_link_add" }] });
    await service.close();
    expect(service.mcp(member("u1"))).toEqual({ instructions: [], tools: [] });
  });

  test("offers a plugin's tools only to the members a workspace enabled it for", async () => {
    db.exec("INSERT INTO workspace_members VALUES ('w1','u1','member'),('w1','u2','member'),('w2','u1','member')");
    await restart({ plugins: withTools(["github_pulls"], ["otti_links"]) });
    db.exec("UPDATE workspace_plugin_settings SET memberScope='selected' WHERE workspaceId='w1' AND pluginId='r5d'");
    db.exec("INSERT INTO workspace_plugin_members VALUES ('w1','r5d','u2')");
    expect(service.mcp(member("u1"))).toEqual({ instructions: ["GitHub fixture."], tools: [expect.objectContaining({ name: "github_pulls" })] });
    expect(service.mcp(member("u2")).tools.map((item) => item.name)).toEqual(["github_pulls", "otti_links"]);
    // Instance administrators get it where it is enabled for every member, or for them.
    expect(service.mcp({ id: "root", role: "admin" }).tools.map((item) => item.name)).toEqual(["github_pulls"]);
    // Another workspace that enables it for every member offers it to its own members.
    db.exec("INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES ('w2','r5d',1,'{}','{}')");
    expect(service.mcp(member("u1")).tools.map((item) => item.name)).toEqual(["github_pulls", "otti_links"]);
    expect(service.mcp({ id: "root", role: "admin" }).tools.map((item) => item.name)).toEqual(["github_pulls", "otti_links"]);
  });

  test("tool names carry their plugin's prefix, its ID unless it sets one, are well formed and unique", async () => {
    const make = (github: string[], r5d: string[], r5dPrefix: string | null = "otti") => new PluginService(db, { key: Buffer.alloc(32), baseUrl: "http://localhost", allowInsecureLocalhost: false, plugins: withTools(github, r5d, r5dPrefix) });
    // r5d's prefix is otti: its ID is no prefix of its tools.
    for (const names of [["github_pulls"], ["r5d_links"], ["otti"], ["otti_"], ["otti__links"], ["Otti_links"], ["otti_links", "otti_links"]])
      expect(() => make([], names)).toThrow("Invalid MCP tool name");
    await make([], ["otti_links", "otti_link_add"]).close();
    // Without a prefix of its own, a plugin's tools start with its ID.
    expect(() => make([], ["otti_links"], null)).toThrow("Invalid MCP tool name");
    expect(() => make(["r5d_links"], [])).toThrow("Invalid MCP tool name");
    await make(["github_pulls"], ["r5d_links", "r5d_link_add"], null).close();
    // Each plugin's tools have a namespace of their own.
    expect(() => make(["github_pulls"], ["github_links"], "github")).toThrow("MCP tool prefix github of plugin r5d is another plugin's");
  });
});
