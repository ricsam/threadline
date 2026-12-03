import { type Api, CliError, clean, safeBody, table } from "./core";
import type { Spec } from "./views";

/** An escape hatch to every tool the server's /mcp endpoint offers the key, plugin tools included:
 * the same tools an MCP client gets, called with the CLI's host and token. */
type Flags = Record<string, string[]>;
export const mcpSpecs: Record<string, Spec> = {
  "list-mcp-tools": { args: [0, 100], usage: "list-mcp-tools takes at most 100 tool names." },
  "run-mcp-tool": { values: ["file"], args: [1, 2], usage: "run-mcp-tool expects a tool name and at most one JSON argument." },
};
export const MCP_HELP = `  list-mcp-tools [NAME...]
  run-mcp-tool NAME [JSON | --file PATH|-]`;
export const MCP_HELP_NOTES = `run-mcp-tool calls a tool of the server's MCP endpoint with a JSON object of
arguments: any tool list-mcp-tools shows for your key, plugin tools included;
list-mcp-tools NAME shows a tool's description and input schema. A workspace field in
the JSON wins; otherwise --workspace or THREADLINE_WORKSPACE is added, and without
either the server picks your only joined workspace. The tool's text is printed, JSON
pretty-printed; --json prints the complete MCP result. A tool call waits up to 60
seconds and is never retried.`;
// MCP's tool name characters.
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;

type Tool = { name: string; title?: string; description?: string; annotations?: { readOnlyHint?: boolean };
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] } };
type Block = { type?: string; text?: string; data?: string; mimeType?: string; uri?: string; resource?: { uri?: string; text?: string } };
type ToolResult = { content?: Block[]; structuredContent?: unknown; isError?: boolean };

/** A tool's arguments are one JSON object. */
function toolArguments(text: string, source: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new CliError(`${source} must be valid JSON.`, 2); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CliError(`${source} must be a JSON object of tool arguments.`, 2);
  return value as Record<string, unknown>;
}
/** Usage checks before any request. */
export function validateMcpFlags(command: string, args: string[], flags: Flags) {
  const run = command === "run-mcp-tool";
  for (const name of run ? args.slice(0, 1) : args)
    if (!TOOL_NAME.test(name)) throw new CliError(`Invalid tool name: ${name}. Run threadline list-mcp-tools for the names.`, 2);
  if (flags.file?.some((value) => !value.trim())) throw new CliError("--file cannot be empty.", 2);
  if (flags.file && args.length > 1) throw new CliError("Use only one of a JSON argument and --file.", 2);
  if (run && args[1] !== undefined) toolArguments(args[1], "The JSON argument");
}

/** JSON for a terminal: JSON.stringify escapes C0 controls but not C1, so escape those too (same JSON value). */
const pretty = (value: unknown) => JSON.stringify(value ?? null, null, 2).replace(/[\x7f-\x9f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
/** Threadline tools answer with JSON text; other text is printed as it is, without control characters. */
function text(value: string) {
  try {
    const parsed = JSON.parse(value);
    if (parsed !== null && typeof parsed === "object") return pretty(parsed);
  } catch {}
  return safeBody(value);
}
const blocks = (result: ToolResult) => Array.isArray(result.content) ? result.content.filter((block): block is Block => !!block && typeof block === "object") : [];
const bytes = (data: unknown) => typeof data === "string" ? Math.floor(data.length * 3 / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0) : 0;
function render(result: ToolResult) {
  const parts = blocks(result).map((block) => {
    switch (block.type) {
      case "text": return text(typeof block.text === "string" ? block.text : "");
      case "image": case "audio": return `[${block.type} ${clean(block.mimeType)}, ${bytes(block.data)} bytes; --json includes its base64 data]`;
      case "resource_link": return `[resource link ${clean(block.uri)}]`;
      case "resource": return typeof block.resource?.text === "string" ? text(block.resource.text) : `[resource ${clean(block.resource?.uri)}; --json includes its data]`;
      default: return `[${clean(block.type ?? "unknown")} content; --json includes it]`;
    }
  });
  if (!parts.length && result.structuredContent !== undefined) parts.push(pretty(result.structuredContent));
  return parts.join("\n") || "The tool returned no content.";
}
const access = (tool: Tool) => tool.annotations?.readOnlyHint === true ? "read" : "write";
function inputs(tool: Tool) {
  const required = new Set(Array.isArray(tool.inputSchema?.required) ? tool.inputSchema.required : []);
  return Object.keys(tool.inputSchema?.properties ?? {}).map((key) => required.has(key) ? key : `${key}?`).join(", ") || "none";
}
const describe = (tool: Tool) => [`${clean(tool.name)} (${access(tool)})`, ...(tool.title ? [clean(tool.title)] : []),
  safeBody(tool.description ?? ""), "", "Input schema:", pretty(tool.inputSchema ?? {})].join("\n");
const missing = "read-only keys have no write tools, and a plugin's tools appear only while the plugin is enabled in one of your workspaces";

/** Every tool the key can call, in the server's order, following tools/list pagination. */
async function listTools(api: Api) {
  const tools: Tool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const result = await api.mcp<{ tools?: unknown; nextCursor?: unknown }>("tools/list", cursor === undefined ? {} : { cursor });
    if (!Array.isArray(result.tools) || result.tools.some((tool) => typeof tool?.name !== "string")) throw new CliError("Invalid MCP tool list.");
    tools.push(...result.tools);
    if (typeof result.nextCursor !== "string" || !result.nextCursor || result.nextCursor === cursor) return tools;
    cursor = result.nextCursor;
  }
  throw new CliError("The MCP tool list did not end after 20 pages.");
}

export async function runMcpCommand(command: string, args: string[], flags: Flags, context: {
  api: Api; workspace?: string; readInput: (path: string) => Promise<string>; out: (data: unknown, human: string) => void;
}) {
  const { api, out } = context;
  if (command === "list-mcp-tools") {
    const tools = await listTools(api);
    if (!args.length) {
      out({ tools }, tools.length ? `${table(["NAME", "ACCESS", "INPUTS"], tools.map((tool) => [tool.name, access(tool), inputs(tool)]))}\n\nRun threadline list-mcp-tools NAME for a tool's description and input schema.`
        : "This key has no MCP tools.");
      return;
    }
    const named = args.map((name) => tools.find((tool) => tool.name === name)
      ?? (() => { throw new CliError(`No MCP tool ${name} for this key: ${missing}. Run threadline list-mcp-tools.`, 2); })());
    out({ tools: named }, named.map(describe).join("\n\n"));
    return;
  }
  const name = args[0]!;
  const input = flags.file ? toolArguments(await context.readInput(flags.file[0]!), "--file") : args[1] === undefined ? {} : toolArguments(args[1], "The JSON argument");
  // Explicit arguments win; the CLI's workspace selection fills in an omitted workspace.
  if (input.workspace === undefined) { if (context.workspace !== undefined) input.workspace = context.workspace; }
  else if (flags.workspace && input.workspace !== flags.workspace[0]) throw new CliError("--workspace conflicts with the workspace in the tool arguments.", 2);
  let result: ToolResult;
  try { result = await api.mcp<ToolResult>("tools/call", { name, arguments: input }); }
  catch (error) {
    if (error instanceof CliError && (error as { mcpCode?: unknown }).mcpCode === -32602 && /not found/i.test(error.message))
      throw new CliError(`${error.message}: ${missing}. Run threadline list-mcp-tools.`, 2);
    throw error;
  }
  if (result.isError) {
    const message = blocks(result).flatMap((block) => block.type === "text" && typeof block.text === "string" ? [block.text] : []).join(" ").trim() || "the tool reported an error";
    // REST failures keep the CLI's exit codes: 4 for authentication/access, 2 for invalid arguments.
    throw new CliError(`${name} failed: ${message}`, /^REST 40[13]\b/.test(message) ? 4 : /^Input validation error\b/.test(message) ? 2 : 1);
  }
  out(result, render(result));
}
