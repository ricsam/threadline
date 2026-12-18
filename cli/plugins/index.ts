import { pluginRegistry, withPluginName } from "../../shared/plugins";
import { CliError, clean, issueTarget, workspaceSlug } from "../core";
import type { Model } from "../model";
import { grid } from "../output";
import type { Format } from "../render";
import type { Spec } from "../views";
import { githubCli } from "./github";
import { gitmcpCli } from "./gitmcp";
import { r5dCli } from "./r5d";
import type { CliPlugin, Flags, PluginCommand, PluginConfig } from "./types";

/** Plugins' CLI commands, `threadline plugin PLUGIN COMMAND`: first-party compiled modules
 * only, like the server's and the browser's plugin registries. A command runs only while its
 * plugin is enabled for the caller in the selected workspace: for all of its members, or for them.
 * PLUGIN is the plugin's spelling or one of its aliases: plugin git-mcp and plugin gitmcp run
 * the same commands. The Octomerge plugin's commands run only as plugin otti, not by its ID. */
export const cliPlugins: CliPlugin[] = [githubCli, gitmcpCli, r5dCli];
/** How help, usage and messages spell a plugin: otti for r5d, git-mcp for gitmcp, otherwise its ID. */
const spelling = (plugin: CliPlugin) => plugin.spelling ?? plugin.id;
/** The words that run a plugin's commands after `plugin`: its spelling, then its aliases. */
const words = (plugin: CliPlugin) => [spelling(plugin), ...(plugin.aliases ?? [])];
const COMMAND_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** A malformed or repeated command name or plugin spelling (list is plugin list), or a plugin
 * the server does not have, is a programming error. */
const spellings = new Set(["list"]);
for (const plugin of cliPlugins) {
  const names = new Set<string>();
  if (!pluginRegistry.some((entry) => entry.id === plugin.id)) throw new Error(`Unknown plugin ${plugin.id}`);
  for (const word of words(plugin)) {
    if (!COMMAND_NAME.test(word) || spellings.has(word)) throw new Error(`Invalid spelling ${word} of plugin ${plugin.id}`);
    spellings.add(word);
  }
  for (const command of plugin.commands) {
    if (!COMMAND_NAME.test(command.name) || names.has(command.name)) throw new Error(`Invalid command ${command.name} of plugin ${plugin.id}`);
    names.add(command.name);
  }
}
/** A plugin's name and description as people know it by default, such as Octomerge for r5d. */
const metadata = (plugin: CliPlugin) => {
  const entry = pluginRegistry.find((item) => item.id === plugin.id)!;
  return withPluginName(entry, entry.name);
};
const key = (plugin: CliPlugin, command: PluginCommand) => `plugin ${spelling(plugin)} ${command.name}`;
const usageLine = (plugin: CliPlugin, command: PluginCommand) => `${key(plugin, command)}${command.synopsis ? ` ${command.synopsis}` : ""}`;

export const pluginSpecs: Record<string, Spec> = {
  "plugin list": { args: 0 },
  ...Object.fromEntries(cliPlugins.flatMap((plugin) => plugin.commands.map((command) => [key(plugin, command), command.spec]))),
};
/** Commands whose text is a table, where -o wide and --no-headers apply. */
export const pluginTabular = ["plugin list", ...cliPlugins.flatMap((plugin) => plugin.commands.filter((command) => command.tabular).map((command) => key(plugin, command)))];

const commandLines = (plugin: CliPlugin) => plugin.commands.map((command) => `  ${usageLine(plugin, command)}`).join("\n");
export const PLUGIN_HELP = ["  plugin list", ...cliPlugins.map(commandLines)].join("\n");
const GENERAL_NOTES = `Plugins add commands while they are enabled for you in the selected workspace: plugin
list shows which plugins are, and a plugin's command says when its plugin is not (exit 1).
REMOTE is a remote name of the git checkout in the current directory, a remote URL,
HOST/PATH or an OWNER/REPO: on GitHub, or on the plugin's git-mcp server for plugin git-mcp.`;
export const PLUGIN_HELP_NOTES = [GENERAL_NOTES, ...cliPlugins.flatMap((plugin) => plugin.notes ? [plugin.notes] : [])].join("\n\n");
/** Help sections: `plugin` for every plugin command, `plugin PLUGIN` for one plugin's. */
export const pluginSections: Record<string, string[]> = {
  plugin: [PLUGIN_HELP, PLUGIN_HELP_NOTES],
  ...Object.fromEntries(cliPlugins.map((plugin) => [`plugin ${spelling(plugin)}`, [`  plugin list\n${commandLines(plugin)}`, [GENERAL_NOTES, ...(plugin.notes ? [plugin.notes] : [])].join("\n\n")]])),
};

/** The plugin command of `plugin PLUGIN COMMAND`, by the plugin's spelling or an alias, or a
 * usage error naming what exists. */
function pluginCommand(word: string, name: string | undefined): { plugin: CliPlugin; command: PluginCommand | undefined } {
  const plugin = cliPlugins.find((item) => words(item).includes(word));
  if (!plugin) throw new CliError(`No plugin ${clean(word)} has CLI commands. Plugins with commands: ${cliPlugins.map(spelling).join(", ")}. Run threadline plugin list.`, 2);
  const command = name === undefined ? undefined : plugin.commands.find((item) => item.name === name);
  if (name !== undefined && !command) throw new CliError(`The ${metadata(plugin).name} plugin has no command ${clean(name)}. Its commands: ${plugin.commands.map((item) => item.name).join(", ")}. Run threadline plugin ${spelling(plugin)} --help.`, 2);
  return { plugin, command };
}
/** `plugin PLUGIN [COMMAND]` as help and messages spell it, whichever word it was given in:
 * plugin gitmcp project is plugin git-mcp project. A usage error names what exists. */
export function pluginCommandName(word: string, name?: string): string {
  const { plugin, command } = pluginCommand(word, name);
  return command ? key(plugin, command) : `plugin ${spelling(plugin)}`;
}
const resolve = (command: string) => {
  const [, word, name] = command.split(" ");
  return pluginCommand(word!, name) as { plugin: CliPlugin; command: PluginCommand };
};
/** Usage checks before any request. */
export function validatePluginFlags(command: string, args: string[], flags: Flags) {
  if (command !== "plugin list") resolve(command).command.validate?.(args, flags);
}
/** Issue URLs name their workspace, which must agree with any selection. */
export function pluginWorkspace(command: string, args: string[], flags: Flags, host: string, selected?: string): string {
  let workspace = selected === undefined ? undefined : workspaceSlug(selected);
  const targets = command === "plugin list" ? [] : resolve(command).command.issueTargets?.(args, flags) ?? [];
  for (const raw of targets) {
    const target = issueTarget(raw, host, workspace);
    if (/^https?:/i.test(raw)) workspace = target.workspace;
  }
  return workspace ?? "default";
}

/** The plugins enabled for the caller in the selected workspace, with their public settings.
 * Servers before 0.50.0 give them to browser sessions only: null there. */
async function pluginConfig(model: Model): Promise<PluginConfig | null> {
  try { return await model.api.request<PluginConfig>("/api/plugins"); }
  catch (error) {
    const failure = error as { status?: unknown; apiError?: unknown };
    if (failure.status === 403 && failure.apiError === "API key does not allow this operation") return null;
    throw error;
  }
}

export type PluginRunContext = { model: Model; args: string[]; flags: Flags; format: Format; out: (data: unknown, human: string) => void };
/** An http(s) origin without credentials, or null. */
function origin(value: unknown): string | null {
  try {
    const url = new URL(String(value));
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}
export async function runPluginCommand(command: string, context: PluginRunContext) {
  const { model, format, out } = context;
  const config = await pluginConfig(model);
  if (command === "plugin list") {
    const plugins = cliPlugins.map((plugin) => ({
      id: plugin.id, name: metadata(plugin).name, description: metadata(plugin).description,
      enabled: config ? config.plugins.some((entry) => entry.id === plugin.id) : null,
      commands: plugin.commands.map((item) => ({ name: item.name, usage: `threadline ${usageLine(plugin, item)}`, summary: item.summary })),
    }));
    // PLUGIN is the word to type after `plugin`, its spelling; an alias works there too.
    const rows = plugins.map((plugin, index) => [spelling(cliPlugins[index]!), plugin.name, plugin.enabled === null ? "unknown" : plugin.enabled ? "yes" : "no",
      plugin.commands.map((item) => item.name).join(", ")]);
    const aliases = cliPlugins.flatMap((plugin) => (plugin.aliases ?? []).map((alias) => `plugin ${alias} is plugin ${spelling(plugin)}`));
    out({ workspace: model.workspace, plugins }, [
      grid(["PLUGIN", "NAME", "ENABLED", "COMMANDS"], rows, { noHeaders: format.noHeaders }),
      "",
      config ? `ENABLED is for you in workspace ${model.workspace}. Run threadline plugin PLUGIN --help for a plugin's commands${aliases.length ? ` (${aliases.join(", ")})` : ""}.`
        : "This server does not tell API keys which plugins are enabled (Threadline 0.50.0 or newer does). Commands of a plugin that is not enabled fail with the server's reason.",
    ].join("\n"));
    return;
  }
  const { plugin, command: definition } = resolve(command);
  const name = metadata(plugin).name;
  const enabled = config?.plugins.find((entry) => entry.id === plugin.id);
  if (config && !enabled)
    throw new CliError(`The ${name} plugin is not enabled for you in workspace ${model.workspace}, so threadline ${key(plugin, definition)} is unavailable there. A workspace administrator enables it, for every member or for selected members, under Workspace settings → Plugins; threadline plugin list shows the plugins enabled for you in a workspace.`, 1);
  if (!config && definition.needsSettings)
    throw new CliError(`threadline ${key(plugin, definition)} reads the ${name} plugin's settings, which this server gives only to browsers: it needs Threadline 0.50.0 or newer.`, 1);
  await definition.run({ ...context, plugin, settings: enabled?.values ?? null, baseUrl: (config && origin(config.baseUrl)) || model.host });
}
