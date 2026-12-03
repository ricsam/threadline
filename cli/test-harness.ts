import { afterAll, afterEach, beforeAll, beforeEach, expect } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app";
import type { PluginDefinition } from "../server/plugins";
import { run } from "./index";
import { CliError } from "./core";

/** Local-only end-to-end harness: the real CLI over HTTP against a temporary server with
 * two members, Richie (workspace administrator) and Alice, and the projects Website
 * (created by Richie) and API. Each test owns exactly its mkdtemp directory and server.
 * Plugins are off unless the options name definitions (without network checks or tasks). */
export type Issue = { id: string; number: number; updatedAt: string; title: string };
export function harness(name: string, options: { pluginDefinitions?: PluginDefinition[]; r5dShareWaitMs?: number } = {}) {
  const saved = { ...process.env };
  const state = {} as {
    directory: string; app: ReturnType<typeof createApp>; server: ReturnType<typeof Bun.serve>; host: string;
    richie: string; alice: string; richieKey: string; aliceKey: string; readKey: string;
  };
  const timestamp = "2026-01-01T00:00:00.000Z";
  const user = (id: string, userName: string, role: "admin" | "member") => {
    state.app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, userName, `${userName.toLowerCase()}@example.test`, timestamp);
    state.app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess,viewScope,viewPermission) VALUES ('default',?,?,'full','all','write')").run(id, role);
  };
  const token = (userId: string, write = true) => {
    const value = `tlk_${randomBytes(32).toString("base64url")}`;
    state.app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
      .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "CLI test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
    return value;
  };
  beforeAll(() => { process.env = { ...saved }; });
  afterAll(() => { process.env = saved; });
  beforeEach(async () => {
    state.directory = mkdtempSync(join(tmpdir(), `threadline-cli-${name}-`));
    state.app = createApp({ dataDir: join(state.directory, "data"), baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 23).toString("base64"),
      migrationWorkspaceSlug: "team", migrationWorkspaceName: "Team", pluginDefinitions: options.pluginDefinitions ?? [], r5dShareWaitMs: options.r5dShareWaitMs });
    state.richie = randomUUID(); state.alice = randomUUID();
    user(state.richie, "Richie", "admin"); user(state.alice, "Alice", "member");
    state.richieKey = token(state.richie); state.aliceKey = token(state.alice); state.readKey = token(state.richie, false);
    state.server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request, bun) => state.app.fetch(request, { remoteAddress: bun.requestIP(request)?.address }) });
    state.host = `http://127.0.0.1:${state.server.port}`;
    await rest("/api/projects", "POST", { name: "Website", slug: "website", description: "The public website." });
    await rest("/api/projects", "POST", { name: "API", slug: "api" });
  });
  afterEach(async () => {
    state.server?.stop(true);
    if (state.app) { await state.app.plugins.close(); state.app.db.close(); }
    if (state.directory) rmSync(state.directory, { recursive: true, force: true });
  });
  /** One CLI command with this test's server (env overrides; undefined unsets), as a terminal-less run. */
  async function cli(argv: string[], env: Record<string, string | undefined> = {}) {
    const settings = { THREADLINE_HOST: state.host, THREADLINE_TOKEN: state.richieKey, THREADLINE_WORKSPACE: "team", THREADLINE_CONFIG_DIR: join(state.directory, "config"), COLUMNS: undefined, ...env };
    for (const [key, value] of Object.entries(settings)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    const lines: string[] = [], errors: string[] = [];
    const { log, error } = console;
    const tty = process.stdout.isTTY;
    console.log = (...items: unknown[]) => { lines.push(items.join(" ")); };
    console.error = (...items: unknown[]) => { errors.push(items.join(" ")); };
    // Rows are cut to a terminal's width; tests read untruncated output unless they set COLUMNS.
    process.stdout.isTTY = false;
    try {
      await run(argv);
      return { code: 0, stdout: lines.join("\n"), stderr: errors.join("\n"), error: "" };
    } catch (failure) {
      if (!(failure instanceof CliError)) throw failure;
      return { code: failure.code, stdout: lines.join("\n"), stderr: errors.join("\n"), error: failure.message };
    } finally { console.log = log; console.error = error; process.stdout.isTTY = tty; }
  }
  async function json(argv: string[], env: Record<string, string | undefined> = {}) {
    const result = await cli([...argv, "--json"], env);
    if (result.code) throw new Error(`${argv.join(" ")}: ${result.error}`);
    return JSON.parse(result.stdout);
  }
  async function rest(path: string, method = "GET", body?: unknown, key = state.richieKey) {
    const response = await state.app.request(path, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Workspace-Slug": "team" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    expect({ path, status: response.status, data: response.ok ? undefined : data }).toEqual({ path, status: 200, data: undefined });
    return data;
  }
  async function issue(body: string, extra: Record<string, unknown> = {}, project = "website", key = state.richieKey): Promise<Issue> {
    return (await rest(project ? `/api/projects/${project}/issues` : "/api/issues", "POST", { body, ...extra }, key)).issue;
  }
  /** The REST issue as it is now. */
  const current = async (target: Issue) => (await rest(`/api/issues/${target.id}`)).issue;
  return { state, cli, json, rest, issue, current };
}
