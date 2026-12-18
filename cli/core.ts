import { constants } from "node:fs";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, open, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve, parse as parsePath } from "node:path";
import { version } from "./package.json";

export class CliError extends Error {
  constructor(message: string, public code = 1) { super(message); }
}
export function hostUrl(raw?: string): string {
  if (!raw) throw new CliError("Set a server with threadline auth config --host https://issues.example.com, or set THREADLINE_HOST.", 2);
  let url: URL;
  try { url = new URL(raw); } catch { throw new CliError("Invalid host URL.", 2); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))))
    throw new CliError("Host must be an HTTPS origin without credentials, path, query or fragment; HTTP is allowed only on loopback.", 2);
  return url.origin;
}
export function workspaceSlug(raw: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw)) throw new CliError("Expected a workspace slug.", 2);
  return raw;
}
export function issueTarget(raw: string, host: string, selectedWorkspace?: string): { number: string; workspace: string } {
  let workspace = selectedWorkspace === undefined ? "default" : workspaceSlug(selectedWorkspace);
  let value = raw;
  if (/^https?:/i.test(value)) {
    let url: URL;
    try { url = new URL(value); } catch { throw new CliError("Invalid issue URL.", 2); }
    if (url.origin !== host || url.username || url.password || url.search || url.hash)
      throw new CliError("Issue URL must belong to THREADLINE_HOST and have no credentials, query or fragment.", 2);
    const match = /^\/w\/([a-z0-9]+(?:-[a-z0-9]+)*)\/issues\/([1-9]\d*)\/?$/.exec(url.pathname);
    if (!match) throw new CliError("Expected an issue URL ending /w/WORKSPACE/issues/NUMBER.", 2);
    if (selectedWorkspace !== undefined && selectedWorkspace !== match[1]) throw new CliError("Issue URL workspace conflicts with --workspace or THREADLINE_WORKSPACE.", 2);
    workspace = match[1]!;
    value = match[2]!;
  }
  value = value.replace(/^!/, "");
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new CliError("Expected a positive issue number, !NUMBER or same-origin issue URL.", 2);
  return { number: value, workspace };
}
// Retained as a number parser; mutations must resolve issueTarget through by-number.
export function issueId(raw: string, host: string): string { return issueTarget(raw, host).number; }
/** A view ID, or a canonical same-origin /w/WORKSPACE/views/ID URL that names its workspace. */
export function viewTarget(raw: string, host: string): { id: string; workspace?: string } {
  if (/^https?:/i.test(raw)) {
    let url: URL;
    try { url = new URL(raw); } catch { throw new CliError("Invalid view URL.", 2); }
    if (url.origin !== host || url.username || url.password || url.search || url.hash)
      throw new CliError("View URL must belong to THREADLINE_HOST and have no credentials, query or fragment.", 2);
    const match = /^\/w\/([a-z0-9]+(?:-[a-z0-9]+)*)\/views\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/?$/.exec(url.pathname);
    if (!match) throw new CliError("Expected a view URL ending /w/WORKSPACE/views/ID.", 2);
    return { id: match[2]!, workspace: match[1]! };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(raw)) throw new CliError("Expected a view ID (from view list) or a same-origin view URL.", 2);
  return { id: raw };
}
/** The MCP revision the CLI speaks: one stateless POST per request, with no initialize handshake. */
export const MCP_PROTOCOL_VERSION = "2026-07-28";
/** Tool calls get longer than REST requests: otti_link_add alone may wait 15 seconds for a share. */
export const MCP_TIMEOUT_MS = 60_000;
/** The JSON-RPC response in a finished text/event-stream body, which an MCP server may send instead of JSON. */
function eventStreamResponse(body: string): unknown {
  let data: string[] = [];
  for (const line of [...body.split(/\r\n|\r|\n/), ""]) {
    if (line.startsWith("data:")) { data.push(line.slice(line.startsWith("data: ") ? 6 : 5)); continue; }
    if (line !== "" || !data.length) continue;
    const message = JSON.parse(data.join("\n"));
    data = [];
    if (message && typeof message === "object" && message.id === 1 && ("result" in message || "error" in message)) return message;
  }
  throw new Error("No JSON-RPC response in the event stream");
}
export type RequestOptions = { timeout?: number; signal?: AbortSignal; fresh?: boolean };
export class Api {
  /** One command's reads, so composing output never repeats a request. Any write
   * clears it first: later reads always see the result of the write. */
  private reads = new Map<string, Promise<unknown>>();
  constructor(public host: string, private token?: string, private timeout = 15000, private workspace?: string) {}
  /** One MCP JSON-RPC request to this host's /mcp endpoint with the same bearer token. Never retried: a tool may have committed. */
  async mcp<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.token) throw new CliError("Not authenticated. Run threadline auth login or set THREADLINE_TOKEN.", 4);
    const name = method === "tools/call" && typeof params.name === "string" ? params.name : undefined;
    let response: Response;
    try {
      response = await fetch(`${this.host}/mcp`, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(MCP_TIMEOUT_MS),
        headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json", Authorization: `Bearer ${this.token}`,
          "MCP-Protocol-Version": MCP_PROTOCOL_VERSION, "Mcp-Method": method, ...(name === undefined ? {} : { "Mcp-Name": name }) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: {
          "io.modelcontextprotocol/protocolVersion": MCP_PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "threadline-cli", version },
        } } }),
      });
    } catch { throw new CliError("Request failed or timed out. Mutations are never retried; check server state before retrying."); }
    if (response.status >= 300 && response.status < 400) throw new CliError("Server redirect refused; credentials were not forwarded.");
    const code = response.status === 401 || response.status === 403 ? 4 : 1;
    let body: string, message: any;
    // The timeout also covers reading the body, which a streamed response may hold open.
    try { body = await response.text(); } catch { throw new CliError("Request failed or timed out. Mutations are never retried; check server state before retrying."); }
    try { message = /^\s*text\/event-stream/i.test(response.headers.get("content-type") ?? "") ? eventStreamResponse(body) : JSON.parse(body); }
    catch { throw Object.assign(new CliError(`Server returned non-JSON (HTTP ${response.status}); check that it serves MCP at /mcp.`, code), { status: response.status }); }
    const redact = (text: string) => this.token ? text.replaceAll(this.token, "[redacted]") : text;
    // Threadline's own key, scope, Origin and size checks answer {error: string} before MCP runs.
    if (typeof message?.error === "string") throw Object.assign(new CliError(`HTTP ${response.status}: ${redact(message.error)}`, code), { status: response.status, apiError: message.error });
    if (message?.error && typeof message.error === "object") {
      const { code: mcpCode, message: text } = message.error;
      // Invalid params (an unknown tool, for one) is a usage error; protocol rejections are not.
      throw Object.assign(new CliError(`MCP error ${Number.isInteger(mcpCode) ? mcpCode : "unknown"}: ${typeof text === "string" ? redact(text) : "request failed"}`,
        response.ok && mcpCode === -32602 ? 2 : code), { status: response.status, mcpCode });
    }
    if (!response.ok || message?.jsonrpc !== "2.0" || message.id !== 1 || !message.result || typeof message.result !== "object") throw new CliError(`Invalid MCP response (HTTP ${response.status}).`, code);
    if (message.result.resultType !== undefined && message.result.resultType !== "complete")
      throw new CliError(`The server asked for more input (${clean(message.result.resultType)}), which threadline does not support.`);
    return message.result as T;
  }
  async request<T = any>(path: string, method = "GET", body?: unknown, publicEndpoint = false, options: RequestOptions = {}): Promise<T> {
    if (method !== "GET" || publicEndpoint || options.fresh) {
      if (method !== "GET") this.reads.clear();
      return this.send<T>(path, method, body, publicEndpoint, options);
    }
    let read = this.reads.get(path);
    if (!read) {
      read = this.send(path, method, body, publicEndpoint, options);
      this.reads.set(path, read);
      // A failed read is not remembered: a later attempt asks again.
      read.catch(() => { if (this.reads.get(path) === read) this.reads.delete(path); });
    }
    return read as Promise<T>;
  }
  /** Upload one file as the browser's editor does; returns the attachment. */
  async upload(name: string, bytes: Uint8Array): Promise<{ attachment: { id: string; name: string; url: string; mime: string; size: number } }> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)]), name);
    this.reads.clear();
    return this.send("/api/uploads", "POST", form, false, { timeout: 120_000 });
  }
  private async send<T>(path: string, method: string, body: unknown, publicEndpoint: boolean, options: RequestOptions): Promise<T> {
    if (!path.startsWith("/api/") || new URL(path, this.host).origin !== this.host) throw new CliError("Unsafe API path.", 2);
    if (!publicEndpoint && !this.token) throw new CliError("Not authenticated. Run threadline auth login or set THREADLINE_TOKEN.", 4);
    const multipart = body instanceof FormData;
    let response: Response;
    try {
      const timeout = AbortSignal.timeout(options.timeout ?? this.timeout);
      response = await fetch(this.host + path, {
        method, redirect: "manual", signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
        headers: { Accept: "application/json", ...(this.workspace ? { "X-Workspace-Slug": this.workspace } : {}), ...(body === undefined || multipart ? {} : { "Content-Type": "application/json" }), ...(!publicEndpoint ? { Authorization: `Bearer ${this.token}` } : {}) },
        ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
      });
    } catch { throw new CliError("Request failed or timed out. Mutations are never retried; check server state before retrying."); }
    if (response.status >= 300 && response.status < 400) throw new CliError("Server redirect refused; credentials were not forwarded.");
    let data: any;
    try { data = response.status === 204 ? {} : await response.json(); }
    catch { throw Object.assign(new CliError(`Server returned non-JSON (HTTP ${response.status}).`), { status: response.status }); }
    if (!response.ok) {
      const error = new CliError(`HTTP ${response.status}: ${typeof data?.error === "string" ? (this.token ? data.error.replaceAll(this.token, "[redacted]") : data.error) : "request failed"}`, response.status === 401 || response.status === 403 ? 4 : 1);
      Object.assign(error, { apiError: data?.error, status: response.status });
      throw error;
    }
    return data as T;
  }
}

type Hosts = Record<string, { token: string }>;
export class Store {
  readonly directory: string;
  readonly file: string;
  readonly configFile: string;
  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.directory = resolve(env.THREADLINE_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "threadline"));
    this.file = join(this.directory, "hosts.json");
    this.configFile = join(this.directory, "config.json");
  }
  private async secureDirectory(create: boolean) {
    // Reject symlinks in every existing component, not just hosts.json.
    const root = parsePath(this.directory).root;
    let current = root;
    for (const part of this.directory.slice(root.length).split("/").filter(Boolean)) {
      current = join(current, part);
      let stat;
      try { stat = await lstat(current); } catch (e: any) {
        if (e.code !== "ENOENT") throw e;
        if (!create) return false;
        await mkdir(current, { mode: 0o700 });
        stat = await lstat(current);
      }
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new CliError("Credential directory must not contain symlinks or non-directories.");
    }
    const stat = await lstat(this.directory);
    if (stat.uid !== process.getuid?.()) throw new CliError("Credential directory is not owned by the current user.");
    await chmod(this.directory, 0o700);
    return true;
  }
  private async readJson(path: string, label: string): Promise<unknown> {
    if (!await this.secureDirectory(false)) return {};
    let file;
    try { file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
    catch (e: any) { if (e.code === "ENOENT") return {}; throw new CliError(`Cannot safely open ${label} file.`); }
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.()) throw new CliError(`Unsafe ${label} file ownership or type.`);
      await file.chmod(0o600);
      return JSON.parse(await file.readFile("utf8"));
    } catch (e) { if (e instanceof CliError) throw e; throw new CliError(`Invalid ${label} file; refusing to overwrite it.`); }
    finally { await file.close(); }
  }
  async read(): Promise<Hosts> {
    const data = await this.readJson(this.file, "credential");
    try {
      if (!data || typeof data !== "object" || Array.isArray(data) || Object.entries(data).some(([host, entry]: [string, any]) => hostUrl(host) !== host || typeof entry?.token !== "string")) throw new Error();
      return data as Hosts;
    } catch { throw new CliError("Invalid credential file; refusing to overwrite it."); }
  }
  async readConfig(): Promise<{ host?: string }> {
    const data = await this.readJson(this.configFile, "configuration");
    try {
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
      const entries = Object.entries(data);
      if (entries.some(([key, value]) => key !== "host" || typeof value !== "string" || hostUrl(value) !== value)) throw new Error();
      return data as { host?: string };
    } catch { throw new CliError("Invalid configuration file; refusing to overwrite it."); }
  }
  async saveConfig(host: string | undefined): Promise<void> {
    // Explicit user configuration only: never discover settings in the current directory.
    const config = host === undefined ? {} : { host: hostUrl(host) };
    await this.secureDirectory(true);
    await this.readConfig(); // Refuse malformed or unsafe existing files, even on clear.
    await this.writeJson(this.configFile, config);
  }
  async save(host: string, token?: string) {
    await this.secureDirectory(true);
    const hosts = await this.read();
    if (token) hosts[host] = { token }; else delete hosts[host];
    await this.writeJson(this.file, hosts);
  }
  private async writeJson(path: string, data: unknown): Promise<void> {
    const temporary = join(dirname(path), `.threadline-${crypto.randomUUID()}.tmp`);
    const file = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    try {
      try { await file.writeFile(JSON.stringify(data, null, 2) + "\n"); await file.sync(); }
      finally { await file.close(); }
      await rename(temporary, path);
    } finally { await unlink(temporary).catch(() => {}); }
  }
}
export function clean(value: unknown): string { return String(value ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, " "); }
/** Multi-line server text for a terminal: keeps tabs and newlines, drops other control characters. */
export function safeBody(body: string) { return body.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ""); }

export type ProgramResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean };
/** Run a local program (git, otti) without a shell, with no stdin; null when it is not installed.
 * Output is capped at 1 MiB per stream and the program is killed after timeoutMs. */
export function runProgram(command: string, args: string[], options: { cwd?: string; timeoutMs?: number } = {}): Promise<ProgramResult | null> {
  return new Promise((resolve) => {
    const streams = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
    const sizes = { stdout: 0, stderr: 0 };
    let settled = false, timedOut = false, timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: ProgramResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const child = spawn(command, args, { cwd: options.cwd, stdio: ["ignore", "pipe", "pipe"], shell: false });
    timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, options.timeoutMs ?? 30_000);
    for (const name of ["stdout", "stderr"] as const) child[name].on("data", (chunk: Buffer) => {
      if ((sizes[name] += chunk.length) <= 1024 * 1024) streams[name].push(chunk);
    });
    child.once("error", (error: NodeJS.ErrnoException) => finish(error.code === "ENOENT" ? null : { code: null, stdout: "", stderr: "", timedOut }));
    child.once("close", (code) => finish({ code, timedOut, stdout: Buffer.concat(streams.stdout).toString("utf8"), stderr: Buffer.concat(streams.stderr).toString("utf8") }));
  });
}
export function table(headers: string[], rows: unknown[][]): string {
  const all = [headers, ...rows].map(row => row.map(clean));
  const widths = headers.map((_, i) => Math.max(...all.map(row => row[i]?.length || 0)));
  return all.map(row => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}
