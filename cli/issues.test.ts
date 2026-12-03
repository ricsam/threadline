import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app";
import { run } from "./index";
import { CliError } from "./core";

// Local-only end-to-end coverage: the real CLI over HTTP against a temporary server.
// Each test owns exactly its mkdtemp directory and server.
let directory: string, app: ReturnType<typeof createApp>, server: ReturnType<typeof Bun.serve>;
let owner: string, key: string, host: string;
const timestamp = "2026-01-01T00:00:00.000Z";
const saved = { ...process.env };
async function cli(argv: string[]) {
  const lines: string[] = [];
  const log = console.log;
  Object.assign(process.env, { THREADLINE_HOST: host, THREADLINE_TOKEN: key, THREADLINE_WORKSPACE: "team", THREADLINE_CONFIG_DIR: join(directory, "config") });
  console.log = (...items: unknown[]) => { lines.push(items.join(" ")); };
  try {
    await run(argv);
    return { code: 0, stdout: lines.join("\n"), error: "" };
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return { code: error.code, stdout: lines.join("\n"), error: error.message };
  } finally { console.log = log; }
}
async function issue(body: string, extra: Record<string, unknown> = {}) {
  const response = await app.request("/api/projects/alpha/issues", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Workspace-Slug": "team" }, body: JSON.stringify({ body, ...extra }) });
  expect(response.status).toBe(200);
  return (await response.json()).issue as { id: string; number: number };
}
beforeAll(() => { process.env = { ...saved }; });
afterAll(() => { process.env = saved; });
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-cli-issues-"));
  app = createApp({ dataDir: join(directory, "data"), baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 31).toString("base64"), migrationWorkspaceSlug: "team", migrationWorkspaceName: "Team", pluginDefinitions: [] });
  owner = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,'Owner','owner@example.test','member',?)").run(owner, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member','full')").run(owner);
  key = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), owner, createHash("sha256").update(key).digest("hex"), "CLI test", key.slice(0, 12), JSON.stringify(["read", "write"]), timestamp, "2099-01-01T00:00:00.000Z");
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,'alpha','Alpha','',?,'default',?,?)").run(randomUUID(), timestamp, owner, owner);
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request, bun) => app.fetch(request, { remoteAddress: bun.requestIP(request)?.address }) });
  host = `http://127.0.0.1:${server.port}`;
});
afterEach(async () => {
  server?.stop(true);
  if (app) { await app.plugins.close(); app.db.close(); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

test("issue delete requires --yes and the server's deletion permissions", async () => {
  const target = await issue("# Test issue");
  expect(await cli(["issue", "delete", `!${target.number}`])).toMatchObject({ code: 2, error: expect.stringContaining("Pass --yes to confirm") });
  expect(await cli(["issue", "delete", `!${target.number}`, "--yes"])).toMatchObject({ code: 4, error: "HTTP 403: Only workspace owners and administrators can delete published issues" });
  app.db.query("UPDATE workspace_members SET role='admin' WHERE userId=?").run(owner);
  expect(await cli(["issue", "delete", `${host}/w/team/issues/${target.number}`, "--yes"])).toEqual({ code: 0, stdout: `Permanently deleted !${target.number} Test issue.`, error: "" });
  expect(await cli(["issue", "view", String(target.number)])).toMatchObject({ code: 1, error: "HTTP 404: Issue not found" });
  const draft = await issue("# Draft", { state: "draft" });
  const json = await cli(["issue", "delete", String(draft.number), "--yes", "--json"]);
  expect(JSON.parse(json.stdout)).toEqual({ ok: true, deleted: [{ id: draft.id, number: draft.number, title: "Draft" }] });
});
