import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app";
import { r5dPlugin } from "../server/plugins/r5d";
import type { User } from "../shared/types";
import { run } from "./index";
import { CliError } from "./core";

// Local-only end-to-end coverage: the real CLI over HTTP against a temporary server.
// Each test owns exactly its mkdtemp directory and servers.
let directory: string, app: ReturnType<typeof createApp>, server: ReturnType<typeof Bun.serve>;
let owner: string, key: string, readKey: string, host: string;
const timestamp = "2026-01-01T00:00:00.000Z";
const saved = { ...process.env };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");
function user(name: string, defaultAccess = "full") {
  const id = randomUUID();
  app.db.query("INSERT INTO users(id,name,email,role,createdAt) VALUES (?,?,?,'member',?)").run(id, name, `${id}@example.test`, timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('default',?,'member',?)").run(id, defaultAccess);
  return id;
}
function token(userId: string, write = true) {
  const value = `tlk_${randomBytes(32).toString("base64url")}`;
  app.db.query("INSERT INTO api_keys(id,userId,hash,name,prefix,scopes,source,createdAt,expiresAt) VALUES (?,?,?,?,?,?,'manual',?,?)")
    .run(randomUUID(), userId, createHash("sha256").update(value).digest("hex"), "CLI test", value.slice(0, 12), JSON.stringify(write ? ["read", "write"] : ["read"]), timestamp, "2099-01-01T00:00:00.000Z");
  return value;
}
/** Run one CLI command with this test's server and key (overridable; undefined unsets), returning stdout and the exit code. */
async function cli(argv: string[], env: Record<string, string | undefined> = {}) {
  const settings = { THREADLINE_HOST: host, THREADLINE_TOKEN: key, THREADLINE_WORKSPACE: "team", THREADLINE_CONFIG_DIR: join(directory, "config"), ...env };
  for (const [name, value] of Object.entries(settings)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  const lines: string[] = [];
  const log = console.log;
  console.log = (...items: unknown[]) => { lines.push(items.join(" ")); };
  try {
    await run(argv);
    return { code: 0, stdout: lines.join("\n"), error: "" };
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return { code: error.code, stdout: lines.join("\n"), error: error.message };
  } finally { console.log = log; }
}
async function json(argv: string[], env: Record<string, string | undefined> = {}) {
  const result = await cli([...argv, "--json"], env);
  if (result.code) throw new Error(`${argv.join(" ")}: ${result.error}`);
  return JSON.parse(result.stdout);
}
/** The tool's own result: default output pretty-prints Threadline's JSON text. */
async function tool(name: string, input?: Record<string, unknown>, env: Record<string, string | undefined> = {}) {
  const result = await cli(["run-mcp-tool", name, ...(input === undefined ? [] : [JSON.stringify(input)])], env);
  if (result.code) throw new Error(`${name}: ${result.error}`);
  return JSON.parse(result.stdout);
}
async function rest(path: string, method = "GET", body?: unknown, workspace = "team") {
  const response = await app.request(path, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Workspace-Slug": workspace },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  expect(response.status).toBe(200);
  return response.json();
}
const issue = async (body: string) => (await rest("/api/projects/alpha/issues", "POST", { body })).issue as { id: string; number: number; updatedAt: string };
beforeAll(() => { process.env = { ...saved }; });
afterAll(() => { process.env = saved; });
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "threadline-cli-mcp-"));
  // The real r5d definition without its settings check and feed task: no network access. Disabled until a test enables it.
  app = createApp({ dataDir: join(directory, "data"), baseUrl: "http://localhost:3000", production: false, encryptionKey: Buffer.alloc(32, 37).toString("base64"),
    migrationWorkspaceSlug: "team", migrationWorkspaceName: "Team", pluginDefinitions: [{ ...r5dPlugin, check: undefined, task: undefined }], r5dShareWaitMs: 50 });
  owner = user("Owner");
  key = token(owner); readKey = token(owner, false);
  app.db.query("INSERT INTO projects(id,slug,name,description,createdAt,workspaceId,creatorId,ownerId) VALUES (?,'alpha','Alpha','',?,'default',?,?)").run(randomUUID(), timestamp, owner, owner);
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request, bun) => app.fetch(request, { remoteAddress: bun.requestIP(request)?.address }) });
  host = `http://127.0.0.1:${server.port}`;
});
afterEach(async () => {
  server?.stop(true);
  if (app) { await app.plugins.close(); app.db.close(); }
  if (directory) rmSync(directory, { recursive: true, force: true });
});

test("list-mcp-tools lists the key's tools, and NAME shows a tool's description and input schema", async () => {
  const listed = await cli(["list-mcp-tools"]);
  expect(listed.code).toBe(0);
  expect(listed.stdout).toMatch(/^NAME +ACCESS +INPUTS$/m);
  expect(listed.stdout).toMatch(/^issue_get +read +issueId\?, number\?, workspace\?$/m);
  expect(listed.stdout).toMatch(/^issue_update +write +issueId\?, number\?, body, expectedUpdatedAt, workspace\?$/m);
  expect(listed.stdout).toMatch(/^workspace_list +read +workspace\?$/m);
  expect((await json(["list-mcp-tools"])).tools).toHaveLength(51);
  expect((await json(["list-mcp-tools"], { THREADLINE_TOKEN: readKey })).tools).toHaveLength(18);
  const shown = await cli(["list-mcp-tools", "issue_get"]);
  expect(shown.stdout.split("\n")[0]).toBe("issue_get (read)");
  expect(shown.stdout).toContain("Read an issue and comments");
  expect(shown.stdout).toContain("\nInput schema:\n{\n");
  expect(shown.stdout).toContain(`"number": {`);
  const { tools } = await json(["list-mcp-tools", "issue_get", "workspace_list"]);
  expect(tools.map((item: { name: string }) => item.name)).toEqual(["issue_get", "workspace_list"]);
  expect(tools[0]).toMatchObject({ annotations: { readOnlyHint: true }, inputSchema: { type: "object", additionalProperties: false } });
  expect(await cli(["list-mcp-tools", "issue_create"], { THREADLINE_TOKEN: readKey })).toMatchObject({ code: 2, error: expect.stringContaining("read-only keys have no write tools") });
  expect(await cli(["list-mcp-tools", "--workspace", "team"])).toMatchObject({ code: 2, error: "Unsupported option: --workspace" });
});

test("run-mcp-tool calls a tool with JSON arguments, from an argument or a file, and prints its result", async () => {
  const target = await issue("# Login fails\n\nSteps #bug");
  const shown = await cli(["run-mcp-tool", "issue_get", JSON.stringify({ number: target.number })]);
  expect(shown.code).toBe(0);
  expect(shown.stdout).toStartWith("{\n  \"issue\": {\n");
  const detail = JSON.parse(shown.stdout);
  expect(detail.issue).toMatchObject({ id: target.id, number: target.number, title: "Login fails", labels: ["bug"] });
  // --json prints the complete MCP result: the same tool text, unparsed.
  const raw = await json(["run-mcp-tool", "issue_get", JSON.stringify({ number: target.number })]);
  expect(raw).toMatchObject({ resultType: "complete", content: [{ type: "text" }] });
  expect(JSON.parse(raw.content[0].text)).toEqual(detail);
  expect(raw.isError).toBeUndefined();
  // Write tools work like any other, here with the arguments in a file.
  const file = join(directory, "comment.json");
  writeFileSync(file, JSON.stringify({ number: target.number, body: "Reproduced with the CLI." }));
  const commented = JSON.parse((await cli(["run-mcp-tool", "issue_comment", "--file", file])).stdout);
  expect(commented.comment).toMatchObject({ body: "Reproduced with the CLI.", author: { id: owner, name: "Owner" } });
  expect((await rest(`/api/issues/${target.id}`)).comments.map((comment: { body: string }) => comment.body)).toEqual(["Reproduced with the CLI."]);
  // Arguments are optional for tools without required inputs.
  expect((await tool("project_list")).projects.map((project: { slug: string }) => project.slug)).toEqual(["alpha"]);
});

test("run-mcp-tool adds the CLI's workspace selection unless the arguments name one", async () => {
  app.db.query("INSERT INTO workspaces (id,slug,name,visibility,createdAt) VALUES ('second','other','Other','hidden',?)").run(timestamp);
  app.db.query("INSERT INTO workspace_members(workspaceId,userId,role,defaultAccess) VALUES ('second',?,'member','full')").run(owner);
  const here = await issue("# In team");
  const there = (await rest("/api/issues", "POST", { body: "# In other" }, "other")).issue as { number: number };
  expect(here.number).toBe(there.number);
  const title = async (input: Record<string, unknown>, argv: string[] = [], env: Record<string, string | undefined> = {}) => {
    const result = await cli(["run-mcp-tool", "issue_get", JSON.stringify(input), ...argv], env);
    if (result.code) throw new Error(result.error);
    return JSON.parse(result.stdout).issue.title;
  };
  expect(await title({ number: here.number })).toBe("In team");
  expect(await title({ number: here.number }, ["--workspace", "other"])).toBe("In other");
  expect(await title({ number: here.number }, [], { THREADLINE_WORKSPACE: "other" })).toBe("In other");
  // The arguments' own workspace (a slug or an ID) wins over the environment.
  expect(await title({ number: here.number, workspace: "other" })).toBe("In other");
  expect(await title({ number: here.number, workspace: "second" })).toBe("In other");
  expect(await title({ number: here.number, workspace: "other" }, ["--workspace", "other"])).toBe("In other");
  expect(await cli(["run-mcp-tool", "issue_get", JSON.stringify({ number: here.number, workspace: "other" }), "--workspace", "team"]))
    .toMatchObject({ code: 2, error: "--workspace conflicts with the workspace in the tool arguments." });
  // Without any selection MCP's own rule applies: two joined workspaces need an explicit choice.
  expect(await cli(["run-mcp-tool", "issue_get", JSON.stringify({ number: here.number })], { THREADLINE_WORKSPACE: undefined }))
    .toMatchObject({ code: 1, error: expect.stringContaining("issue_get failed: Specify workspace") });
  expect((await tool("workspace_list", undefined, { THREADLINE_WORKSPACE: undefined })).workspaces.map((w: { slug: string }) => w.slug).sort()).toEqual(["other", "team"]);
});

test("run-mcp-tool otti_link_add links an agent's own session, like the MCP tool", async () => {
  const account = app.db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(owner) as User;
  expect((await cli(["list-mcp-tools"])).stdout).not.toContain("otti_link_add");
  await app.plugins.update("default", "r5d", { enabled: true, values: { baseUrl: "https://r5d.example", team: "acme", apiKey: "otti_team_fixture", launchPrompt: "", projects: [] } }, account);
  const team = "https://r5d.example/t/acme";
  app.db.query("INSERT INTO workspace_plugin_state VALUES ('default','r5d','feed',?)").run(JSON.stringify({ cursor: "1", seen: [], reviews: {}, sessions: {
    agent: { id: "agent", name: "Agent on main", branchName: "main", parentSessionId: null, status: "running", statusVersion: 1, launch: null, workItems: [],
      links: { session: `${team}/s/agent`, branch: `${team}/github.com/acme/app/tree/main` } },
  } }));
  const listed = (await cli(["list-mcp-tools"])).stdout;
  expect(listed).toMatch(/^otti_link_add +write +issueId\?, number\?, sessionId\?, url\?, workspace\?$/m);
  expect(listed).not.toMatch(/r5d/);
  const target = await issue("# Agent work");
  const linked = await tool("otti_link_add", { number: target.number, sessionId: "agent" });
  expect(linked.otti).toEqual({ baseUrl: "https://r5d.example", team: "acme" });
  expect(linked.links).toEqual([{ url: `${team}/s/agent`, kind: "session", title: "Agent on main", available: true }]);
  expect(linked.workItem).toEqual({ url: `http://localhost:3000/w/team/issues/${target.number}`, label: `team!${target.number}`, shortLabel: `!${target.number}`, title: "Agent work", icon: "issue" });
  expect((await tool("otti_links_get", { number: target.number }, { THREADLINE_TOKEN: readKey })).links).toEqual(linked.links);
  expect(await cli(["run-mcp-tool", "otti_link_add", JSON.stringify({ number: target.number, sessionId: "unshared" })]))
    .toMatchObject({ code: 1, error: expect.stringContaining('Session unshared is not shared with the Octomerge team "acme".') });
  expect(await cli(["run-mcp-tool", "otti_link_add", JSON.stringify({ number: target.number, sessionId: "agent" })], { THREADLINE_TOKEN: readKey }))
    .toMatchObject({ code: 2, error: expect.stringContaining("Tool otti_link_add not found") });
  // The old names are gone, not aliases: an unknown tool.
  expect(await cli(["run-mcp-tool", "r5d_link_add", JSON.stringify({ number: target.number, sessionId: "agent" })]))
    .toMatchObject({ code: 2, error: expect.stringContaining("Tool r5d_link_add not found") });
});

test("run-mcp-tool reports tool errors with the CLI's exit codes and checks usage before any request", async () => {
  expect(await cli(["run-mcp-tool", "issue_get", "{\"number\": 999}"])).toEqual({ code: 1, stdout: "", error: "issue_get failed: REST 404: Issue not found" });
  expect(await cli(["run-mcp-tool", "issue_get", "{\"number\": 999}", "--json"])).toMatchObject({ code: 1, stdout: "" });
  expect(await cli(["run-mcp-tool", "issue_get", "{\"number\": \"12\"}"])).toMatchObject({ code: 2, error: expect.stringContaining("issue_get failed: Input validation error") });
  expect(await cli(["run-mcp-tool", "issue_create", "{\"body\": \"# Nope\"}"], { THREADLINE_TOKEN: readKey }))
    .toMatchObject({ code: 2, error: expect.stringMatching(/^MCP error -32602: Tool issue_create not found: read-only keys have no write tools/) });
  // A member who may only read is refused by REST: exit 4, like the CLI's other commands.
  const target = await issue("# Read only for some");
  expect(await cli(["run-mcp-tool", "issue_add_labels", JSON.stringify({ number: target.number, labels: ["bug"] })], { THREADLINE_TOKEN: token(user("Reader", "read")) }))
    .toMatchObject({ code: 4, error: expect.stringContaining("issue_add_labels failed: REST 403") });
  expect(await cli(["run-mcp-tool", "issue_get", "{}"], { THREADLINE_TOKEN: undefined })).toMatchObject({ code: 4, error: expect.stringContaining("Not authenticated") });
  expect(await cli(["run-mcp-tool", "issue_get", "{}"], { THREADLINE_TOKEN: "tlk_revoked" })).toMatchObject({ code: 4, error: "HTTP 401: Valid personal API key required" });
  for (const [argv, error] of [
    [["run-mcp-tool"], "run-mcp-tool expects a tool name and at most one JSON argument."],
    [["run-mcp-tool", "issue_get", "{}", "{}"], "run-mcp-tool expects a tool name and at most one JSON argument."],
    [["run-mcp-tool", "{\"number\": 1}"], "Invalid tool name: {\"number\": 1}. Run threadline list-mcp-tools for the names."],
    [["run-mcp-tool", "issue_get", "{nope"], "The JSON argument must be valid JSON."],
    [["run-mcp-tool", "issue_get", "[1]"], "The JSON argument must be a JSON object of tool arguments."],
    [["run-mcp-tool", "issue_get", "{}", "--file", "input.json"], "Use only one of a JSON argument and --file."],
    [["run-mcp-tool", "issue_get", "--file", join(directory, "missing.json")], "Cannot read the input file."],
    [["run-mcp-tool", "issue_get", "--body", "x"], "Unsupported option: --body"],
    [["list-mcp-tools", "no such tool"], "Invalid tool name: no such tool. Run threadline list-mcp-tools for the names."],
  ] as [string[], string][]) expect(await cli(argv, { THREADLINE_HOST: "http://127.0.0.1:9" })).toEqual({ code: 2, stdout: "", error });
  writeFileSync(join(directory, "list.json"), "[]");
  expect(await cli(["run-mcp-tool", "issue_get", "--file", join(directory, "list.json")])).toMatchObject({ code: 2, error: "--file must be a JSON object of tool arguments." });
  expect((await cli(["run-mcp-tool", "--help"])).stdout).toContain("run-mcp-tool NAME [JSON | --file PATH|-]");
});

test("an image result prints a placeholder, while --json keeps the MCP image block", async () => {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(png)], "shot.png", { type: "image/png" }));
  const uploaded = await app.request("/api/uploads", { method: "POST", headers: { Authorization: `Bearer ${key}`, "X-Workspace-Slug": "team" }, body: form });
  const { attachment } = await uploaded.json() as { attachment: { id: string; url: string } };
  const target = await issue(`# Screenshot\n![Shot](${attachment.url})`);
  const input = JSON.stringify({ number: target.number, attachmentId: attachment.id });
  const lines = (await cli(["run-mcp-tool", "issue_image_get", input])).stdout.split("\n");
  expect(JSON.parse(lines.slice(0, -1).join("\n"))).toMatchObject({ attachmentId: attachment.id, mimeType: "image/png", size: png.length });
  expect(lines.at(-1)).toBe(`[image image/png, ${png.length} bytes; --json includes its base64 data]`);
  const raw = await json(["run-mcp-tool", "issue_image_get", input]);
  expect(raw.content[1]).toEqual({ type: "image", mimeType: "image/png", data: png.toString("base64") });
});

test("speaks stateless MCP 2026-07-28, one request per call, and reads event streams, redirects and errors safely", async () => {
  const requests: { headers: Headers; body: any }[] = [];
  let reply: (body: any) => Response = () => new Response(null, { status: 500 });
  const fake = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const body = await request.json();
    requests.push({ headers: request.headers, body });
    return reply(body);
  } });
  const env = { THREADLINE_HOST: `http://127.0.0.1:${fake.port}` };
  const result = (text: string) => ({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }], resultType: "complete" } });
  try {
    reply = () => Response.json(result(JSON.stringify({ ok: true, note: "a\u009b31mb" })));
    expect(await cli(["run-mcp-tool", "demo_tool", "{\"a\": 1}"], env)).toEqual({ code: 0, stdout: "{\n  \"ok\": true,\n  \"note\": \"a\\u009b31mb\"\n}", error: "" });
    expect(requests).toHaveLength(1);
    const [{ headers, body }] = requests;
    expect(Object.fromEntries(["authorization", "accept", "content-type", "mcp-protocol-version", "mcp-method", "mcp-name", "origin", "cookie"].map((name) => [name, headers.get(name)]))).toEqual({
      authorization: `Bearer ${key}`, accept: "application/json, text/event-stream", "content-type": "application/json",
      "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "demo_tool", origin: null, cookie: null,
    });
    expect(body).toEqual({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "demo_tool", arguments: { a: 1, workspace: "team" }, _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {},
      "io.modelcontextprotocol/clientInfo": { name: "threadline-cli", version: expect.stringMatching(/^\d+\.\d+\.\d+$/) },
    } } });
    // An event stream is read like JSON; a notification before the response is skipped. Text keeps no terminal escapes.
    reply = () => new Response(`event: message\ndata: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\nevent: message\ndata: ${JSON.stringify(result("plain \u001b[31mred\u001b[0m\ttext\nline"))}\n\n`, { headers: { "Content-Type": "text/event-stream" } });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toEqual({ code: 0, stdout: "plain [31mred[0m\ttext\nline", error: "" });
    // Redirects are refused without following them, and a failed call is never repeated.
    requests.length = 0;
    reply = () => new Response(null, { status: 307, headers: { Location: `${env.THREADLINE_HOST}/elsewhere` } });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toMatchObject({ code: 1, error: "Server redirect refused; credentials were not forwarded." });
    reply = () => new Response("<html>Sign in</html>", { headers: { "Content-Type": "text/html" } });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toMatchObject({ code: 1, error: "Server returned non-JSON (HTTP 200); check that it serves MCP at /mcp." });
    reply = () => Response.json({ error: "Invalid origin" }, { status: 403 });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toMatchObject({ code: 4, error: "HTTP 403: Invalid origin" });
    reply = () => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32603, message: `Internal error near ${key}` } });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toMatchObject({ code: 1, error: "MCP error -32603: Internal error near [redacted]" });
    reply = () => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32020, message: "Header mismatch" } }, { status: 400 });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toMatchObject({ code: 1, error: "MCP error -32020: Header mismatch" });
    reply = () => Response.json({ jsonrpc: "2.0", id: 1, result: { resultType: "input_required", inputRequests: {} } });
    expect(await cli(["run-mcp-tool", "demo_tool"], env)).toMatchObject({ code: 1, error: "The server asked for more input (input_required), which threadline does not support." });
    reply = () => Response.json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "Failed" }], isError: true, resultType: "complete" } });
    expect(await cli(["run-mcp-tool", "demo_tool", "--json"], env)).toEqual({ code: 1, stdout: "", error: "demo_tool failed: Failed" });
    expect(requests).toHaveLength(7);
    // tools/list follows pagination cursors.
    reply = (request) => Response.json({ jsonrpc: "2.0", id: 1, result: request.params.cursor === "page-2"
      ? { tools: [{ name: "second", inputSchema: { type: "object" } }], resultType: "complete" }
      : { tools: [{ name: "first", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { a: {}, b: {} }, required: ["a"] } }], nextCursor: "page-2", resultType: "complete" } });
    expect((await json(["list-mcp-tools"], env)).tools.map((item: { name: string }) => item.name)).toEqual(["first", "second"]);
    expect((await cli(["list-mcp-tools"], env)).stdout).toStartWith("NAME    ACCESS  INPUTS\nfirst   read    a, b?\nsecond  write   none\n");
    expect(requests.at(-1)!.headers.get("mcp-method")).toBe("tools/list");
    expect(requests.at(-1)!.headers.get("mcp-name")).toBeNull();
  } finally { fake.stop(true); }
});
