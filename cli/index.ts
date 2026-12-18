#!/usr/bin/env bun
import { readFile } from "node:fs/promises";
import { hostname } from "node:os";
import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import type { DeviceAuthorization, ApiKeyInfo } from "../shared/api-access";
import type { User } from "../shared/types";
import { Api, CliError, Store, clean, hostUrl, issueTarget, workspaceSlug, table } from "./core";
import { runViewCommand, validateViewFlags, viewSpecs, viewWorkspace, VIEW_HELP, VIEW_HELP_NOTES, type Spec } from "./views";
import { mcpSpecs, runMcpCommand, validateMcpFlags, MCP_HELP, MCP_HELP_NOTES } from "./mcp";
import { issueSpecs, issueWorkspace, runIssueCommand, validateIssueFlags, ISSUE_HELP, ISSUE_HELP_NOTES } from "./issues";
import { projectSpecs, runProjectCommand, validateProjectFlags, PROJECT_HELP, PROJECT_HELP_NOTES } from "./projects";
import { inboxSpecs, runInboxCommand, validateInboxFlags, INBOX_HELP, INBOX_HELP_NOTES } from "./inbox";
import { pluginCommandName, pluginSections, pluginSpecs, pluginTabular, pluginWorkspace, runPluginCommand, validatePluginFlags, PLUGIN_HELP, PLUGIN_HELP_NOTES } from "./plugins";
import { Model } from "./model";
import { version } from "./package.json";

const INTRO = `threadline ${version} — non-interactive issue tracking

Save your server with auth config --host URL (THREADLINE_HOST overrides it).
Authenticate with auth login or THREADLINE_TOKEN. Text output shows status at a glance;
--json (or -o json) prints the complete objects instead, for jq.
`;
const AUTH_HELP = `  auth config [--host URL | --clear]     Show, set or clear the saved server
  auth login [--no-browser | --with-token] [--name NAME]
  auth status
  auth logout
  workspace list`;
const NOTES = `Data commands accept --workspace SLUG (overrides THREADLINE_WORKSPACE; default: default).
Issue and view URLs infer their workspace and must agree with an explicit workspace setting.
Lists print one row per issue with titles cut to the terminal width; -o wide adds columns
and --no-headers drops the header row. --help shows this help; NOUN --help shows one part;
--version prints the CLI's version.

Body is Markdown; --title is server-compatible heading input, not a separate stored title.
Edit --project moves the issue. List defaults: open, newest first, limit 30. Repeat --label
to require every label. Delete permanently removes issues with their comments and history;
it cannot be undone, so it requires --yes. Published issues need a workspace owner or
administrator; your own drafts need only you.
--with-token reads a manual key from stdin (never pass credentials as arguments).
Exit codes: 0 success; 1 request/storage failure; 2 usage; 4 authentication/access.`;
const SECTIONS: Record<string, string[]> = {
  auth: [AUTH_HELP], workspace: [AUTH_HELP],
  project: [PROJECT_HELP, PROJECT_HELP_NOTES],
  issue: [ISSUE_HELP, ISSUE_HELP_NOTES], comment: [ISSUE_HELP, ISSUE_HELP_NOTES],
  notification: [INBOX_HELP, INBOX_HELP_NOTES], status: [INBOX_HELP, INBOX_HELP_NOTES], stats: [INBOX_HELP, INBOX_HELP_NOTES],
  view: [VIEW_HELP, VIEW_HELP_NOTES], canvas: [VIEW_HELP, VIEW_HELP_NOTES], table: [VIEW_HELP, VIEW_HELP_NOTES], board: [VIEW_HELP, VIEW_HELP_NOTES],
  "list-mcp-tools": [MCP_HELP, MCP_HELP_NOTES], "run-mcp-tool": [MCP_HELP, MCP_HELP_NOTES],
  ...pluginSections,
};
const HELP = `${INTRO}
${AUTH_HELP}
${PROJECT_HELP}
${ISSUE_HELP}
${INBOX_HELP}
${VIEW_HELP}
${MCP_HELP}
${PLUGIN_HELP}

${NOTES}

${PROJECT_HELP_NOTES}

${ISSUE_HELP_NOTES}

${INBOX_HELP_NOTES}

${VIEW_HELP_NOTES}

${MCP_HELP_NOTES}

${PLUGIN_HELP_NOTES}
`;
const help = (noun?: string) => noun && SECTIONS[noun] ? `${INTRO}\n${SECTIONS[noun]!.join("\n\n")}\n\nRun threadline --help for every command and the general notes.\n` : HELP;
const specs: Record<string, Spec> = {
  "auth config": { values: ["host"], booleans: ["clear"], args: 0 },
  "auth login": { values: ["name"], booleans: ["no-browser", "with-token"], args: 0 },
  "auth status": { args: 0 }, "auth logout": { args: 0 },
  "workspace list": { args: 0 },
  ...projectSpecs,
  ...issueSpecs,
  ...inboxSpecs,
  ...viewSpecs,
  ...mcpSpecs,
  ...pluginSpecs,
};
/** Commands whose text is a table, where -o wide and --no-headers apply. */
const TABULAR = new Set(["issue list", "issue deps", "issue backlinks", "issue annotations", "table view", "board view", "canvas view", "board sort",
  "project list", "project view", "project board", "project lanes", "project sort", "notification list", "notification wait", "status", "issue tag", "issue mention", ...pluginTabular]);
const nouns = ["auth", "workspace", "project", "issue", "comment", "notification", "view", "canvas", "table", "board", "plugin"];
// Single-word commands; plugin commands are plugin PLUGIN COMMAND; every other command is NOUN VERB.
const singles = new Set([...Object.keys(mcpSpecs), "status", "stats"]);
const HELP_WORDS = ["--help", "-h", "help"];
export function parse(argv: string[]) {
  const helpResult = (noun?: string) => ({ command: "help", noun, args: [] as string[], flags: {} as Record<string, string[]>, ordered: [] as [string, string][] });
  if (!argv.length || argv.length === 1 && HELP_WORDS.includes(argv[0]!)) return helpResult();
  if (argv.length === 1 && argv[0] === "--version") return { ...helpResult(), command: "version" };
  if (argv.length === 2 && (nouns.includes(argv[0]!) || singles.has(argv[0]!)) && ["--help", "-h"].includes(argv[1]!)) return helpResult(argv[0]);
  const single = singles.has(argv[0]!);
  // plugin PLUGIN COMMAND; a bare plugin or plugin PLUGIN shows help. PLUGIN is a plugin's spelling
  // or an alias, and the command takes the spelling help shows: plugin gitmcp project is plugin git-mcp project.
  const plugin = argv[0] === "plugin" && argv[1] !== "list" ? argv[1] : undefined;
  if (argv[0] === "plugin" && (argv.length === 1 || HELP_WORDS.includes(argv[1]!))) return helpResult("plugin");
  if (plugin !== undefined && (argv.length === 2 || HELP_WORDS.includes(argv[2]!))) return helpResult(pluginCommandName(plugin));
  const words = single ? 1 : plugin !== undefined ? 3 : 2;
  const command = plugin !== undefined ? pluginCommandName(plugin, argv[2]) : argv.slice(0, words).join(" ");
  const spec = specs[command];
  if (!spec) throw new CliError("Unknown command. Run threadline --help.", 2);
  const flags: Record<string, string[]> = {};
  // Repeated lane/sync options apply in command-line order.
  const ordered: [string, string][] = [];
  const args: string[] = [];
  // Tool listing covers every workspace: only auth and it lack --workspace.
  const workspaceOption = !command.startsWith("auth ") && command !== "list-mcp-tools";
  for (let i = words; i < argv.length; i++) {
    let value = argv[i]!;
    if (!value.startsWith("-")) { args.push(value); continue; }
    if (value === "-h") { flags.help = ["true"]; continue; }
    // -o FORMAT, -oFORMAT, --output FORMAT and --output=FORMAT; --json is -o json.
    if (value === "-o" || /^-o[a-z]/.test(value)) value = value === "-o" ? "--output" : `--output=${value.slice(2)}`;
    const match = /^--([a-z-]+)(?:=(.*))?$/s.exec(value);
    if (!match) throw new CliError(`Unsupported option: ${clean(value)}`, 2);
    const key = match[1]!;
    const boolean = ["json", "help", ...(TABULAR.has(command) ? ["no-headers"] : []), ...(spec.booleans || [])].includes(key);
    if (!boolean && key !== "output" && !spec.values?.includes(key) && !(key === "workspace" && workspaceOption)) throw new CliError(`Unsupported option: --${key}`, 2);
    if (flags[key] && key !== "label" && !spec.repeat?.includes(key)) throw new CliError(`Duplicate option: --${key}`, 2);
    let input = match[2];
    if (boolean) {
      if (input !== undefined) throw new CliError(`--${key} does not take a value.`, 2);
      input = "true";
    } else if (input === undefined) {
      input = argv[++i];
      if (input === undefined || input.startsWith("--")) throw new CliError(`--${key} requires a value.`, 2);
    }
    (flags[key] ||= []).push(input);
    ordered.push([key, input]);
  }
  if (flags.help) return { ...helpResult(single ? command : plugin !== undefined ? command.split(" ").slice(0, 2).join(" ") : command.split(" ")[0]), flags };
  if (flags.output) {
    const format = flags.output[0]!;
    if (format === "json") flags.json = ["true"];
    else if (format !== "wide") throw new CliError("Unsupported output format: use -o json or -o wide.", 2);
    else if (!TABULAR.has(command)) throw new CliError(`-o wide applies to list output, not ${command}.`, 2);
  }
  const [min, max] = typeof spec.args === "number" ? [spec.args, spec.args] : spec.args;
  if (args.length < min || args.length > max) throw new CliError(spec.usage ?? (min === max ? `${command} expects ${min} positional argument(s).` : `${command} expects a view and 1-${max - 1} issues.`), 2);
  if (flags.host && flags.clear) throw new CliError("Use only one of --host and --clear.", 2);
  if (flags.host) hostUrl(flags.host[0]);
  if (flags.workspace) workspaceSlug(flags.workspace[0]!);
  if (flags.body && flags["body-file"]) throw new CliError("Use only one of --body and --body-file.", 2);
  if (flags["with-token"] && (flags["no-browser"] || flags.name)) throw new CliError("--with-token cannot be combined with --no-browser or --name.", 2);
  // A project's slug, name or short slug (findProject); names have at most 100 characters.
  if (flags.project && (!flags.project[0]!.trim() || flags.project[0]!.length > 100)) throw new CliError("--project requires a project: its slug from project list, or its name.", 2);
  if (flags.state && !(command === "issue list" ? ["open", "closed", "draft", "all"] : ["open", "draft"]).includes(flags.state[0]!)) throw new CliError("Unsupported --state.", 2);
  if (flags.limit && (!/^[1-9]\d*$/.test(flags.limit[0]!) || !Number.isSafeInteger(Number(flags.limit[0])))) throw new CliError("--limit must be a positive safe integer.", 2);
  for (const key of ["name", "title", "label"]) if (flags[key]?.some(value => !value.trim())) throw new CliError(`--${key} cannot be empty.`, 2);
  if (flags.title && flags.title[0]!.length > 300) throw new CliError("--title must be at most 300 characters.", 2);
  if (flags.name && flags.name[0]!.length > 100) throw new CliError("--name must be at most 100 characters.", 2);
  if (command === "issue create" && !flags.title && !flags.body && !flags["body-file"]) throw new CliError("Creation requires --body, --body-file or --title.", 2);
  if (command === "issue comment" && !flags.body && !flags["body-file"]) throw new CliError("Comment requires --body or --body-file.", 2);
  if (Object.hasOwn(issueSpecs, command)) validateIssueFlags(command, args, flags);
  if (Object.hasOwn(projectSpecs, command)) validateProjectFlags(command, args, flags);
  if (Object.hasOwn(inboxSpecs, command)) validateInboxFlags(command, args, flags);
  if (Object.hasOwn(viewSpecs, command)) validateViewFlags(command, flags);
  if (Object.hasOwn(mcpSpecs, command)) validateMcpFlags(command, args, flags);
  if (Object.hasOwn(pluginSpecs, command)) validatePluginFlags(command, args, flags);
  const stdin = [flags["body-file"], flags["comment-file"], flags["description-file"], flags["filters-file"], flags["value-file"], flags.file].filter((value) => value?.[0] === "-");
  if (stdin.length > 1) throw new CliError("Only one option can read stdin.", 2);
  return { command, args, flags, ordered };
}
async function stdin(): Promise<string> {
  if (process.stdin.isTTY) throw new CliError("Pipe input on stdin; interactive input is not supported.", 2);
  return text(process.stdin);
}
export async function openBrowser(url: string, timeoutMs = 3000): Promise<boolean> {
  const command = process.platform === "darwin" ? ["open", url] : process.platform === "linux" ? ["xdg-open", url] : null;
  if (!command) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<boolean>(resolve => {
      const child = spawn(command[0]!, command.slice(1), { stdio: "ignore", shell: false });
      child.once("error", () => resolve(false));
      child.once("exit", code => resolve(code === 0));
      timer = setTimeout(() => { child.kill("SIGKILL"); resolve(false); }, timeoutMs);
    });
  } catch { return false; }
  finally { if (timer) clearTimeout(timer); }
}
function verificationUrl(raw: string, host: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new CliError("Server returned an invalid verification URL."); }
  if (url.origin !== host || url.username || url.password) throw new CliError("Server returned a cross-origin verification URL; refusing to open it.");
  return url.href;
}
function deviceLoginError(error: unknown): unknown {
  const result = error as { status?: number; apiError?: unknown };
  if ((result?.status === 403 && result.apiError === "Invalid origin") || result?.status === 401 || result?.status === 404) {
    return new CliError("This server rejected CLI device authorization. It may be running a Threadline version without CLI/API-key support, or a proxy may be enforcing browser-only authentication. Upgrade the server to a CLI-capable image (Threadline 0.24.0 or newer), check BASE_URL matches this endpoint, and ensure /api/auth/device/code and /api/auth/device/token reach the server unchanged. Do not disable CSRF or TLS checks.", 4);
  }
  return error;
}
type Identity = { user: User; key: ApiKeyInfo };
async function login(host: string, store: Store, flags: Record<string, string[]>) {
  // Verify storage before issuing a new token. Never log the token or device code.
  await store.read();
  let token: string;
  let identity: Identity;
  if (flags["with-token"]) {
    token = (await stdin()).trim();
    if (!token || /\s/.test(token)) throw new CliError("Expected one token on stdin.", 2);
    identity = await new Api(host, token).request<Identity>("/api/me");
  } else {
    const api = new Api(host);
    let device: DeviceAuthorization;
    try {
      device = await api.request<DeviceAuthorization>("/api/auth/device/code", "POST", { name: flags.name?.[0] || `threadline on ${hostname()}`.slice(0, 100), scopes: ["read", "write"] }, true);
    } catch (error) {
      throw deviceLoginError(error);
    }
    if (!device.deviceCode || !device.userCode || !Number.isFinite(device.expiresIn) || device.expiresIn <= 0 || !Number.isFinite(device.interval) || device.interval <= 0) throw new CliError("Invalid device authorization response.");
    const deadline = Date.now() + device.expiresIn * 1000;
    const url = verificationUrl(device.verificationUriComplete, host);
    verificationUrl(device.verificationUri, host);
    console.error(`Open ${clean(url)}\nVerification code: ${clean(device.userCode)}`);
    if (!flags["no-browser"] && !await openBrowser(url)) console.error("Could not open a browser; use the URL above.");
    let interval = device.interval * 1000;
    for (;;) {
      if (Date.now() + interval >= deadline) throw new CliError("Device authorization expired. Run auth login again.", 4);
      await sleep(interval);
      try {
        const result = await api.request<Identity & { accessToken: string; tokenType: string }>("/api/auth/device/token", "POST", { deviceCode: device.deviceCode }, true);
        if (!result.accessToken || result.tokenType !== "Bearer") throw new CliError("Invalid token response.");
        token = result.accessToken;
        identity = { user: result.user, key: result.key };
        break;
      } catch (e: any) {
        if (e.status === 400 && e.apiError === "authorization_pending") continue;
        if (e.status === 400 && e.apiError === "slow_down") { interval += 5000; continue; }
        if (e.status === 400 && e.apiError === "access_denied") throw new CliError("Device authorization denied.", 4);
        if (e.status === 400 && e.apiError === "expired_token") throw new CliError("Device authorization expired. Run auth login again.", 4);
        // Proxies may echo the posted device code; only known diagnostics are safe.
        const diagnostic = deviceLoginError(e);
        if (diagnostic !== e) throw diagnostic;
        throw new CliError("Device token request failed. Run auth login again; check API keys for any issued token.");
      }
    }
  }
  await store.save(host, token);
  return { host, ...identity, source: "saved" };
}
export async function run(argv = process.argv.slice(2)) {
  const { command, args, flags, ordered, noun } = parse(argv) as ReturnType<typeof parse> & { noun?: string };
  if (command === "help") { console.log(help(noun)); return; }
  if (command === "version") { console.log(`threadline ${version}`); return; }
  const store = new Store();
  const out = (data: unknown, human: string) => console.log(flags.json ? JSON.stringify(data, null, 2) : human);
  if (command === "auth config") {
    // Validate any override before changing disk state; config never performs a request.
    const environment = process.env.THREADLINE_HOST;
    const environmentHost = environment ? hostUrl(environment) : undefined;
    if (flags.host) await store.saveConfig(hostUrl(flags.host[0]));
    else if (flags.clear) await store.saveConfig(undefined);
    const config = await store.readConfig();
    const effectiveHost = environmentHost ?? config.host ?? null;
    const source = environment ? "environment" : config.host ? "config" : null;
    out({ host: config.host ?? null, effectiveHost, source, configFile: store.configFile },
      `Saved host: ${config.host ?? "not set"}\nEffective host: ${effectiveHost ?? "not set"}${source ? ` (${source})` : ""}\nConfig: ${store.configFile}${environment ? "\nTHREADLINE_HOST overrides the saved setting; unset it to use the configured host." : ""}`);
    return;
  }
  // Explicit environment override never changes the persisted default.
  const host = hostUrl(process.env.THREADLINE_HOST || (await store.readConfig()).host);
  if (command === "auth login") {
    const data = await login(host, store, flags);
    out(data, `Logged in to ${host} as ${clean(data.user.email)}.`);
    return;
  }
  const envToken = process.env.THREADLINE_TOKEN;
  const savedToken = envToken ? undefined : (await store.read())[host]?.token;
  const token = envToken || savedToken;
  if (token && /\s/.test(token)) throw new CliError("Token contains whitespace.", 2);
  const isData = !command.startsWith("auth ");
  const selectedWorkspace = flags.workspace?.[0] ?? (process.env.THREADLINE_WORKSPACE || undefined);
  const viewCommand = Object.hasOwn(viewSpecs, command);
  const issueCommand = Object.hasOwn(issueSpecs, command);
  const pluginCommandSelected = Object.hasOwn(pluginSpecs, command);
  const workspace = !isData ? undefined : viewCommand ? viewWorkspace(command, args, flags, host, selectedWorkspace)
    : issueCommand ? issueWorkspace(command, args, flags, host, selectedWorkspace)
    : pluginCommandSelected ? pluginWorkspace(command, args, flags, host, selectedWorkspace)
    : flags.issue ? issueTarget(flags.issue[0]!, host, selectedWorkspace).workspace
    : workspaceSlug(selectedWorkspace ?? "default");
  const api = new Api(host, token, 15000, workspace);
  const readInput = async (path: string) => {
    try { return path === "-" ? await stdin() : await readFile(path, "utf8"); }
    catch (e) { if (e instanceof CliError) throw e; throw new CliError("Cannot read the input file.", 2); }
  };
  const format = { wide: flags.output?.[0] === "wide", noHeaders: !!flags["no-headers"] };
  const model = new Model(api, host, workspace ?? "default");
  if (viewCommand) {
    await runViewCommand(command, args, flags, ordered, { api, host, workspace: workspace!, out, readInput, model, format });
    return;
  }
  if (Object.hasOwn(mcpSpecs, command)) {
    // Only an explicit selection is added to tool arguments (validated above); otherwise MCP's own rule applies.
    await runMcpCommand(command, args, flags, { api, out, readInput, workspace: selectedWorkspace });
    return;
  }
  if (issueCommand) return runIssueCommand(command, { model, args, flags, format, json: !!flags.json, out, readInput });
  if (Object.hasOwn(projectSpecs, command)) return runProjectCommand(command, { model, args, flags, ordered, format, out, readInput });
  if (Object.hasOwn(inboxSpecs, command)) return runInboxCommand(command, { model, args, flags, format, out });
  if (pluginCommandSelected) return runPluginCommand(command, { model, args, flags, format, out });
  if (command === "auth status") {
    const data = await api.request<Identity>("/api/me");
    out({ host, source: envToken ? "environment" : "saved", ...data }, `${host}\nUser: ${clean(data.user.email)}\nSource: ${envToken ? "THREADLINE_TOKEN" : "saved token"}\nScopes: ${data.key.scopes.join(", ")}\nExpires: ${clean(data.key.expiresAt)}`);
  } else if (command === "auth logout") {
    // Read first so an unsafe local file cannot cause revocation followed by a storage surprise.
    const saved = await store.read();
    await api.request("/api/me/token", "DELETE");
    if (saved[host]?.token === token) await store.save(host);
    out({ host, revoked: true, savedTokenRemoved: saved[host]?.token === token }, `Revoked current token for ${host}.${envToken ? " Unset THREADLINE_TOKEN in your shell." : " Removed saved token."}`);
  } else if (command === "workspace list") {
    const data = await api.request<{ workspaces: { slug: string; name: string; role: string | null }[] }>("/api/workspaces");
    out(data, table(["SLUG", "NAME", "ROLE"], data.workspaces.map(w => [w.slug, w.name, w.role ?? "not a member"])));
  }
}
// Only the Bun source/compiled entry self-starts. npm-entry owns Node startup.
if (typeof Bun !== "undefined" && import.meta.main) {
  run().catch(error => {
    // Do not echo arbitrary fetch/OS errors: these can contain authorization data.
    console.error(`threadline: ${error instanceof CliError ? clean(error.message) : "Operation failed (storage or invalid server response)."}`);
    process.exitCode = error instanceof CliError ? error.code : 1;
  });
}
