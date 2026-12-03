import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app";
import { githubPlugin, type GitHubPull } from "./github";
import type { ExternalLink } from "../../shared/plugins";

// Local-only coverage of the links a GitHub poll saves: api.github.com is
// answered in-process, and the plugin's own checks, task and hooks are off.
const timestamp = "2026-01-01T00:00:00.000Z";
let directory: string, app: ReturnType<typeof createApp>, cookie: string;
let pulls: Partial<GitHubPull>[];
const realFetch = globalThis.fetch;
async function request(path: string, method = "GET", body?: unknown) {
  const response = await app.request(`/api/${path}`, { method, headers: { Cookie: cookie, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
const pull = (number: number, fields: Partial<GitHubPull> = {}): Partial<GitHubPull> => ({
  id: 9000 + number, number, title: `Pull request ${number}`, body: "", state: "open", draft: false, merged_at: null, updated_at: timestamp, ...fields,
});
async function issue(body: string) {
  return (await request("projects/one/issues", "POST", { body, labels: [] })).data.issue as { id: string; number: number };
}
const links = async (id: string) => (await request(`issues/${id}/external-links`)).data.links as ExternalLink[];
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-github-links-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 7).toString("base64"), migrationWorkspaceSlug: "test",
    pluginDefinitions: [{ ...githubPlugin, check: undefined, task: undefined, hook: undefined }] });
  app.db.query("INSERT INTO projects (id,slug,name,description,createdAt,workspaceId) VALUES ('p1','one','One','',?,'default')").run(timestamp);
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(id, "Administrator", `${id}@test.invalid`, "member", timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(id);
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), id, Date.now() + 60000);
  cookie = `session=${token}`;
  pulls = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const shape = (item: Partial<GitHubPull>) => ({ ...item, base: { repo: { full_name: "acme/one" }, ref: "main" } });
    if (url.pathname === "/repos/acme/one") return Response.json({ full_name: "acme/one", default_branch: "main" });
    if (url.pathname === "/repos/acme/one/pulls") return Response.json(url.searchParams.get("page") === "1" ? pulls.filter((item) => item.state === "closed").map(shape) : []);
    const found = pulls.find((item) => url.pathname === `/repos/acme/one/pulls/${item.number}`);
    return found ? Response.json(shape(found)) : Response.json({ message: "Not Found" }, { status: 404 });
  }) as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  await app.plugins.close();
  app.db.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("GitHub pull request links", () => {
  test("show each pull request's own title, and the older title when GitHub sends none", async () => {
    const linked = await issue("# Login\n\nClosed by https://github.com/acme/one/pull/12 and closed by https://github.com/acme/one/pull/13");
    pulls = [pull(12, { title: "  Fix the login\n redirect loop " }), pull(13, { title: undefined, draft: true })];
    expect((await request("workspaces/test/plugins/github", "PUT", { enabled: true, values: { token: "github-fixture-token", projects: [{ projectId: "p1", repository: "acme/one" }] } })).status).toBe(200);
    expect(await request("workspaces/test/plugins/github/poll", "POST", {})).toEqual({ status: 200, data: { ok: true } });
    expect((await links(linked.id)).map((link) => [link.title, link.status, link.url])).toEqual([
      ["Fix the login redirect loop", "Open", "https://github.com/acme/one/pull/12"],
      ["Draft PR #13", "Draft", "https://github.com/acme/one/pull/13"],
    ]);

    // Saved links refresh their titles on the next poll, as after an upgrade.
    pulls = [pull(12, { title: "Fix the login redirect loop after OIDC sign-in" }), pull(13, { title: "Keyboard shortcuts", draft: true })];
    await request("workspaces/test/plugins/github/poll", "POST", {});
    expect((await links(linked.id)).map((link) => link.title)).toEqual(["Fix the login redirect loop after OIDC sign-in", "Keyboard shortcuts"]);
  });

  test("a resolving merge links the merged pull request by its title", async () => {
    const closing = await issue("# Speed up the board\n\nNo directive here.");
    expect((await request("workspaces/test/plugins/github", "PUT", { enabled: true, values: { token: "github-fixture-token", projects: [{ projectId: "p1", repository: "acme/one" }] } })).status).toBe(200);
    const merged = new Date(Date.now() + 60000).toISOString();
    pulls = [pull(21, { title: "Cache board lanes", state: "closed", merged_at: merged, updated_at: merged, body: `Closes http://localhost:3000/w/test/issues/${closing.number}` })];
    expect((await request("workspaces/test/plugins/github/poll", "POST", {})).status).toBe(200);
    expect((await request(`issues/${closing.id}`)).data.issue.state).toBe("closed");
    expect((await links(closing.id)).map((link) => [link.title, link.status])).toEqual([["Cache board lanes", "Merged"]]);
  });

  test("a poll that finds nothing new writes nothing", async () => {
    const linked = await issue("# Login\n\nClosed by https://github.com/acme/one/pull/12");
    pulls = [pull(12, { title: "Fix the login" })];
    expect((await request("workspaces/test/plugins/github", "PUT", { enabled: true, values: { token: "github-fixture-token", projects: [{ projectId: "p1", repository: "acme/one" }] } })).status).toBe(200);
    await request("workspaces/test/plugins/github/poll", "POST", {});
    const changes = () => (app.db.query("SELECT total_changes() AS changes").get() as { changes: number }).changes;
    const before = changes();
    expect((await request("workspaces/test/plugins/github/poll", "POST", {})).status).toBe(200);
    expect(changes()).toBe(before);
    pulls = [pull(12, { title: "Fix the login redirect", updated_at: "2026-01-02T00:00:00.000Z" })];
    await request("workspaces/test/plugins/github/poll", "POST", {});
    expect(changes()).toBeGreaterThan(before);
    expect((await links(linked.id)).map((link) => link.title)).toEqual(["Fix the login redirect"]);
  });
});

describe("Batched external links", () => {
  test("one request returns the links of every issue a page shows", async () => {
    const first = await issue("# First\n\nClosed by https://github.com/acme/one/pull/12");
    const second = await issue("# Second\n\nClosed by https://github.com/acme/one/pull/13");
    const plain = await issue("# Plain");
    pulls = [pull(12), pull(13)];
    expect((await request("workspaces/test/plugins/github", "PUT", { enabled: true, values: { token: "github-fixture-token", projects: [{ projectId: "p1", repository: "acme/one" }] } })).status).toBe(200);
    await request("workspaces/test/plugins/github/poll", "POST", {});
    // Someone else's draft is indistinguishable from an issue that does not exist.
    const author = randomUUID();
    app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Author',?,'member',?)").run(author, `${author}@test.invalid`, timestamp);
    const draft = String((app.db.query("INSERT INTO issues(workspaceId,number,projectId,title,body,status,priority,labels,authorId,createdAt,updatedAt,isDraft) VALUES ('default',99,'p1','Draft','# Draft','backlog','none','[]',?,?,?,1) RETURNING id").get(author, timestamp, timestamp) as { id: number }).id);
    const ids = [first.id, second.id, plain.id, draft, "999999", first.id];
    const batch = await request(`issues/external-links?ids=${ids.join(",")}`);
    expect(batch.status).toBe(200);
    expect(batch.data.links).toEqual({ [first.id]: await links(first.id), [second.id]: await links(second.id), [plain.id]: [] });
    expect(batch.data.links[first.id].map((link: ExternalLink) => link.url)).toEqual(["https://github.com/acme/one/pull/12"]);
    expect(batch.data.missing).toEqual([draft, "999999"]);
    for (const query of ["", "ids=", "ids=abc", "ids=1,,2", `ids=${Array.from({ length: 201 }, (_, index) => index + 1).join(",")}`])
      expect((await request(`issues/external-links${query ? `?${query}` : ""}`)).status).toBe(400);
    // The single-issue route still answers, for pages loaded before the upgrade.
    expect((await request(`issues/${second.id}/external-links`)).data.links).toEqual(batch.data.links[second.id]);
  });
});
