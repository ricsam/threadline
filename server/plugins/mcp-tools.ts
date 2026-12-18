import type { z } from "zod";

/**
 * What a plugin-contributed MCP tool can do. Like every core tool it acts only
 * through Threadline's REST API, with the caller's bearer key and the selected
 * workspace, so REST stays the one place that authorizes and mutates.
 */
export type PluginMcpContext = {
  rest<T>(path: string, method?: string, body?: unknown): Promise<T>;
  /** Exactly one of issueId (internal ID) or number (workspace-local display number). */
  resolveIssue(input: { issueId?: string; number?: number }): Promise<string>;
  /** The canonical `/w/WORKSPACE/issues/NUMBER` URL. */
  issueUrl(issue: { number: number; workspaceSlug?: string }): string;
  workspaceSlug: string;
};
export type PluginMcpTool<S extends z.ZodRawShape = z.ZodRawShape> = {
  /** `<prefix>_<name>`, the prefix being the plugin's mcpToolPrefix or ID: lowercase letters, digits and single underscores. */
  name: string;
  description: string;
  /** Input fields; the MCP layer adds `workspace` and rejects unknown fields. */
  input: S;
  /** Write tools are offered to read/write keys only. */
  write: boolean;
  run(input: z.infer<z.ZodObject<S>>, context: PluginMcpContext): Promise<unknown>;
};
/** Infers a tool's input type from its shape. Leaf module: plugins define tools at load time. */
export const pluginMcpTool = <S extends z.ZodRawShape>(tool: PluginMcpTool<S>) => tool as unknown as PluginMcpTool;
