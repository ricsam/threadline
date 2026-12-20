import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app";
import { r5dPlugin } from "./r5d";

// Local-only coverage of the Octomerge plugin's settings check: Octomerge's team
// API is answered in-process, and the feed task is off. No key here is real.
const SERVER = "https://octomerge.example";
const key = (prefix: string, fill = "0") => `${prefix}_team_${"a1".repeat(10)}_${fill.repeat(64)}`;
const OTTI_KEY = key("otti"), R5D_KEY = key("r5d", "b");
const timestamp = "2026-01-01T00:00:00.000Z";
let directory: string, app: ReturnType<typeof createApp>, cookie: string;
/** The keys Octomerge's team API accepts, and the Authorization header of every request it got. */
let accepted: Set<string>, seen: string[], foreign: string[];
const realFetch = globalThis.fetch;

async function save(values: Record<string, unknown>) {
  const response = await app.request("/api/workspaces/test/plugins/r5d", { method: "PUT",
    headers: { Cookie: cookie, Origin: "http://localhost:3000", "Content-Type": "application/json", "X-Workspace-Slug": "test" },
    body: JSON.stringify({ enabled: true, values: { baseUrl: SERVER, team: "acme", launchPrompt: "", projects: [], ...values } }) });
  return { status: response.status, data: await response.json() };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-r5d-"));
  app = createApp({ dataDir: directory, baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 7).toString("base64"), migrationWorkspaceSlug: "test",
    pluginDefinitions: [{ ...r5dPlugin, task: undefined }] });
  const actor = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,?,?)").run(actor, "Administrator", `${actor}@test.invalid`, "member", timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'admin','full')").run(actor);
  const token = randomBytes(32).toString("base64url");
  app.db.query("INSERT INTO sessions VALUES (?,?,?)").run(createHash("sha256").update(token).digest("hex"), actor, Date.now() + 600000);
  cookie = `session=${token}`;
  accepted = new Set([OTTI_KEY, R5D_KEY]);
  seen = [];
  foreign = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    // Nothing ever reaches the network: other servers are recorded and unreachable.
    if (url.origin !== SERVER) { foreign.push(url.href); return new Response("Unreachable", { status: 502 }); }
    const authorization = new Headers(init?.headers).get("authorization") ?? "";
    seen.push(`${url.pathname} ${authorization}`);
    if (!accepted.has(authorization.replace(/^Bearer /, ""))) return Response.json({ error: "Unauthorized" }, { status: 401 });
    if (url.pathname !== "/api/v1/teams/acme") return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json({ team: { slug: "acme", name: "Acme" } });
  }) as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  await app.plugins.close();
  app.db.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("the Octomerge plugin's team API key", () => {
  test("takes an otti_team_ key, and an older r5d_team_ key, once the team's API accepts it", async () => {
    for (const apiKey of [OTTI_KEY, R5D_KEY]) {
      const saved = await save({ apiKey });
      expect(saved.status).toBe(200);
      expect(saved.data.plugin).toMatchObject({ id: "r5d", enabled: true, values: { baseUrl: SERVER, team: "acme" }, hasSecrets: { apiKey: true } });
      // The key goes to the team's API as a bearer token, and never back to the browser.
      expect(seen.pop()).toBe(`/api/v1/teams/acme Bearer ${apiKey}`);
      expect(JSON.stringify(saved.data)).not.toContain(apiKey);
    }
    expect(foreign).toEqual([]);
  });

  test("refuses anything else before sending it anywhere, saying which key to enter", async () => {
    const message = "Invalid Octomerge team API key. Enter a team API key (otti_team_…) from the team's Integrations page.";
    for (const apiKey of [
      "otti_team_fixture",
      OTTI_KEY.toUpperCase(),
      OTTI_KEY.replace("otti_team_", "otti_"),
      OTTI_KEY.replace("otti_", "octomerge_"),
      OTTI_KEY.replace("otti_team_", "otti_teams_"),
      OTTI_KEY.replace("_team_", "_api_"),
      OTTI_KEY.slice(0, -1),
      `${OTTI_KEY}0`,
      ` ${OTTI_KEY}`,
      `${OTTI_KEY}\n`,
      OTTI_KEY.replace(/_0/, "_g"),
      R5D_KEY.replace("r5d_team_", "r5d_"),
      "otti_ag_0123456789abcdef",
    ])
      expect(await save({ apiKey })).toEqual({ status: 400, data: { error: message } });
    expect(await save({ apiKey: OTTI_KEY, team: "Acme" })).toEqual({ status: 400, data: { error: "Invalid Octomerge team URL name. Enter the team's URL segment, as in /t/TEAM." } });
    expect(seen).toEqual([]);
    expect(foreign).toEqual([]);
    // Nothing was saved by the refused attempts.
    expect(app.db.query("SELECT COUNT(*) AS count FROM workspace_plugin_settings WHERE pluginId='r5d'").get()).toEqual({ count: 0 });
  });

  test("reports a key the team's API refuses, or a team it does not know, in the workspace's name for the service", async () => {
    accepted.delete(OTTI_KEY);
    expect(await save({ apiKey: OTTI_KEY })).toEqual({ status: 400, data: { error: "Octomerge rejected the team API key. Enter a valid key and save to restart." } });
    accepted.add(OTTI_KEY);
    expect(await save({ apiKey: OTTI_KEY, team: "missing" })).toEqual({ status: 400, data: { error: "The Octomerge team was not found. Check the team URL name and save to restart." } });
    expect(await save({ apiKey: "otti_team_fixture", displayName: "Acme Agents" })).toEqual({ status: 400,
      data: { error: "Invalid Acme Agents team API key. Enter a team API key (otti_team_…) from the team's Integrations page." } });
    expect(seen).toEqual([`/api/v1/teams/acme Bearer ${OTTI_KEY}`, `/api/v1/teams/missing Bearer ${OTTI_KEY}`]);
  });

  test("a saved r5d_team_ key can be replaced by an otti_team_ key without changing anything else", async () => {
    expect((await save({ apiKey: R5D_KEY })).status).toBe(200);
    app.db.query("INSERT INTO workspace_plugin_state VALUES ('default','r5d','feed',?)").run(JSON.stringify({ cursor: "7", seen: [], reviews: {}, sessions: {} }));
    const replaced = await save({ apiKey: OTTI_KEY });
    expect(replaced.status).toBe(200);
    expect(seen.pop()).toBe(`/api/v1/teams/acme Bearer ${OTTI_KEY}`);
    // Same service and team: the feed's state stays, so the feed goes on from its cursor.
    expect(app.db.query("SELECT value FROM workspace_plugin_state WHERE workspaceId='default' AND pluginId='r5d' AND key='feed'").get())
      .toEqual({ value: JSON.stringify({ cursor: "7", seen: [], reviews: {}, sessions: {} }) });
    // A later save without the key keeps the new one: the check sends it again.
    expect((await save({})).status).toBe(200);
    expect(seen.pop()).toBe(`/api/v1/teams/acme Bearer ${OTTI_KEY}`);
  });
});
