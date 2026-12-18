import type { PluginPublicSettings } from "../../shared/plugins";
import type { Model } from "../model";
import type { Format } from "../render";
import type { Spec } from "../views";

export type Flags = Record<string, string[]>;
/** `GET /api/plugins`: the selected workspace's enabled plugins with the public settings
 * its members' browsers get, and the deployment's canonical origin. */
export type PluginConfig = { plugins: PluginPublicSettings[]; baseUrl: string };

export type PluginCommandContext = {
  plugin: CliPlugin;
  model: Model;
  args: string[];
  flags: Flags;
  format: Format;
  out: (data: unknown, human: string) => void;
  /** The plugin's public settings in the selected workspace, or null on servers that do not
   * give them to API keys (before 0.50.0); commands with needsSettings never see null. */
  settings: Record<string, unknown> | null;
  /** The deployment's canonical origin (its BASE_URL), which integrations match issue URLs
   * against; the CLI's host on servers before 0.50.0, which do not tell API keys. */
  baseUrl: string;
};

/** One CLI command of a plugin: `threadline plugin PLUGIN NAME`. It runs only while the
 * plugin is enabled in the selected workspace, and acts through the REST API with the
 * caller's key like every other command. */
export type PluginCommand = {
  /** Lowercase letters, digits and single dashes. */
  name: string;
  /** Arguments and options after the command name, for help. */
  synopsis: string;
  /** One sentence for plugin list --json. */
  summary: string;
  spec: Spec;
  /** Text output is a table, where -o wide and --no-headers apply. */
  tabular?: boolean;
  /** Reads the plugin's settings, which servers before 0.50.0 do not give API keys. */
  needsSettings?: boolean;
  /** The issue targets among the arguments and options: an issue URL selects its workspace. */
  issueTargets?: (args: string[], flags: Flags) => string[];
  /** Usage checks before any request. */
  validate?: (args: string[], flags: Flags) => void;
  run: (context: PluginCommandContext) => Promise<void>;
};

/** A plugin's CLI contribution, by the ID of the server plugin it belongs to. */
export type CliPlugin = {
  id: string;
  /** How help, usage and messages spell the plugin after `plugin`, its ID unless set: r5d's
   * commands are `plugin otti`, after Octomerge's CLI, and its ID does not run them. */
  spelling?: string;
  /** Other words that run its commands after `plugin`, which help and messages never use:
   * git-mcp's commands also run as `plugin gitmcp`, by its ID. */
  aliases?: string[];
  commands: PluginCommand[];
  /** Help paragraphs after the plugin's command lines. */
  notes?: string;
};
