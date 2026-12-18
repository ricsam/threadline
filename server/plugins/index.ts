import type { Database } from "bun:sqlite";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type {
  ExternalLink,
  PluginAdminSettings,
  PluginEvent,
  PluginMembers,
  PluginMetadata,
  PluginPublicSettings,
  R5dManualLink,
} from "../../shared/plugins";
import { PLUGIN_MEMBERS_LIMIT, R5D_DEFAULT_NAME, withPluginName } from "../../shared/plugins";
import type { User } from "../../shared/types";
import { projectAccess, workspaceIdFor } from "../project-access";
import { r5dPlugin, r5dLinks, r5dManualLinks, changeR5dManualLink, r5dSessionShared, type R5dLinkTarget } from "./r5d";
import { githubPlugin } from "./github";
import { githubStorage } from "./github-storage";
import { gitmcpPlugin, gitmcpStorage } from "./gitmcp";
import { automationActor, type RepositoryMapping } from "./repository-automation";
import { githubPullReference } from "../../shared/github-pull-references";
import type { PluginMcpTool } from "./mcp-tools";
export type { PluginMcpContext, PluginMcpTool } from "./mcp-tools";

export class PluginError extends Error {}
export type PluginContext = {
  /** The workspace that owns this configuration. State, links and issue lookups never leave it. */
  workspaceId: string;
  /** What this workspace calls the plugin's service, for the texts people see:
   * the definition's displayName of these settings (r5d's Display name), or its name. */
  name: string;
  values: Record<string, unknown>;
  github?: ReturnType<typeof githubStorage>;
  gitmcp?: ReturnType<typeof gitmcpStorage>;
  signal: AbortSignal;
  baseUrl: string;
  allowInsecureLocalhost: boolean;
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  /** Resolve an explicit workspace-local reference without conflating equal
   * numbers. Issues of other workspaces resolve to null. */
  resolveIssue(workspaceSlug: string, number: string): string | null;
  putLink(issueId: string, link: Omit<ExternalLink, "pluginId">): void;
  removeLinks(externalId?: string): void;
  transaction(fn: () => void): void;
  status(state: string, error?: string): void;
};
export type PluginDefinition = PluginMetadata & {
  defaults: Record<string, unknown>;
  publicFields?: string[];
  /** What a workspace with these settings calls the plugin's service, when a
   * setting can rename it (r5d's Display name); `name` otherwise. */
  displayName?(values: Record<string, unknown>): string;
  check?(context: PluginContext): void | Promise<void>;
  task?(context: PluginContext): Promise<void>;
  hook?(event: PluginEvent, context: PluginContext): void | Promise<void>;
  /** MCP tools offered while the plugin is enabled for the caller in one of their workspaces, after the core tools. */
  mcpTools?: PluginMcpTool[];
  /** What its MCP tool names start with, `<prefix>_`: the plugin ID unless set, such as r5d's
   * otti (otti_link_add), after Octomerge's CLI, which agents know. Unique among plugins. */
  mcpToolPrefix?: string;
  /** Appended to the MCP server instructions while the plugin is enabled for the caller in one of their workspaces. */
  mcpInstructions?: string;
  /**
   * A code host (GitHub, git-mcp): its `projects` setting maps projects to repositories whose
   * merges close issues. Saving validates and normalizes the mappings, binds the automation to
   * the saving administrator (who needs Full access to each mapped project) and starts each new
   * mapping's activation window: merges before it never close issues.
   */
  repositories?: {
    mappings(values: Record<string, unknown>): RepositoryMapping[];
    /** What identifies a mapping's activation window; a mapping saved again under the same key keeps its start. */
    activationKey(mapping: RepositoryMapping, values: Record<string, unknown>): string;
    /** The background checks, run on demand by the bound administrator: POST /api/workspaces/:slug/plugins/:id/poll. */
    poll(context: PluginContext): Promise<void>;
  };
  /**
   * Secrets that belong to the service other settings name: changing any of `settings` requires
   * entering `secret` again, so a saved credential is never sent to another server or team.
   */
  boundSecrets?: { secret: string; settings: string[]; message: (name: string) => string }[];
};
const MCP_TOOL_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;
/** Compiled registries are trusted, but a malformed or shadowing tool name is a programming error. */
function checkMcpTools(plugins: PluginDefinition[]) {
  const names = new Set<string>(), prefixes = new Set<string>();
  for (const plugin of plugins) {
    // Each plugin's tools keep a namespace of their own, as when every prefix was the plugin's ID.
    const prefix = plugin.mcpToolPrefix ?? plugin.id;
    if (prefixes.has(prefix)) throw new Error(`MCP tool prefix ${prefix} of plugin ${plugin.id} is another plugin's`);
    prefixes.add(prefix);
    for (const tool of plugin.mcpTools ?? []) {
      if (!MCP_TOOL_NAME.test(tool.name) || !tool.name.startsWith(`${prefix}_`) || names.has(tool.name))
        throw new Error(`Invalid MCP tool name ${tool.name} for plugin ${plugin.id}`);
      names.add(tool.name);
    }
  }
}
type Stored = {
  enabled: boolean;
  values: Record<string, unknown>;
  secrets: Record<string, string>;
};
/** A saved selection of who gets a plugin, as `PUT /api/workspaces/:slug/plugins/:id` takes it. */
function pluginMembers(input: unknown): PluginMembers {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new PluginError("Invalid plugin members");
  const { scope, userIds, ...rest } = input as Record<string, unknown>;
  if (
    Object.keys(rest).length ||
    (scope !== "all" && scope !== "selected") ||
    !Array.isArray(userIds) ||
    userIds.length > PLUGIN_MEMBERS_LIMIT ||
    userIds.some((id) => typeof id !== "string" || !id || id.length > 200) ||
    new Set(userIds).size !== userIds.length ||
    // Every member has the plugin: there is no one to select.
    (scope === "all" && userIds.length)
  )
    throw new PluginError("Invalid plugin members");
  return { scope, userIds: userIds as string[] };
}
export function safeUrl(value: string, insecure = true) {
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    !["https:", "http:"].includes(url.protocol) ||
    (!insecure && url.protocol !== "https:")
  )
    throw new PluginError("Invalid URL");
  return url;
}
export function serviceUrl(value: string, allowLocal: boolean) {
  const url = safeUrl(value);
  if (
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        allowLocal && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw new PluginError(
      "HTTPS is required (local HTTP requires the localhost development option)",
    );
  return url;
}
/** Each workspace has its own copy of every plugin: runs, statuses and settings updates are keyed by both. */
const instance = (workspaceId: string, pluginId: string) => JSON.stringify([workspaceId, pluginId]);
export class PluginService {
  private plugins: PluginDefinition[];
  private runs = new Map<
    string,
    { controller: AbortController; done: Promise<void> }
  >();
  private statuses = new Map<string, PluginAdminSettings["status"]>();
  // A workspace's r5d feed is immutable between polls. Share its parsed object
  // across issue reads so the derived branch index is built once, not once per row.
  private r5dFeeds = new Map<string, { value: unknown }>();
  private updates = new Map<string, Promise<unknown>>();
  private closed = false;
  private checks = new Set<AbortController>();
  constructor(
    private db: Database,
    private options: {
      key: Buffer;
      baseUrl: string;
      allowInsecureLocalhost: boolean;
      plugins?: PluginDefinition[];
      /** How long linking by session ID waits for a just-shared session to reach the r5d feed. */
      r5dShareWaitMs?: number;
    },
  ) {
    if (options.key.length !== 32)
      throw new Error("Invalid plugin encryption key");
    this.plugins = options.plugins ?? [r5dPlugin, githubPlugin, gitmcpPlugin];
    checkMcpTools(this.plugins);
    const enabled = db.query("SELECT workspaceId,pluginId FROM workspace_plugin_settings WHERE enabled=1 ORDER BY workspaceId")
      .all() as { workspaceId: string; pluginId: string }[];
    for (const plugin of this.plugins)
      for (const row of enabled) if (row.pluginId === plugin.id) this.start(row.workspaceId, plugin);
  }
  private stored(workspaceId: string, plugin: PluginDefinition): Stored {
    const row = this.db
      .query(
        "SELECT enabled,value,secrets FROM workspace_plugin_settings WHERE workspaceId=? AND pluginId=?",
      )
      .get(workspaceId, plugin.id) as {
      enabled: number;
      value: string;
      secrets: string;
    } | null;
    return row
      ? {
          enabled: !!row.enabled,
          // Removed fields (such as r5d's old defaultShare) are no longer
          // settings. Ignore them on read and drop them on the next save.
          values: Object.fromEntries(
            Object.entries(JSON.parse(row.value) as Record<string, unknown>).filter(
              ([name]) => plugin.fields.some((field) => field.name === name && field.type !== "secret"),
            ),
          ),
          secrets: JSON.parse(row.secrets),
        }
      : { enabled: false, values: { ...plugin.defaults }, secrets: {} };
  }
  private encrypt(value: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", this.options.key, iv);
    const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
  }
  private decrypt(value: string) {
    const data = Buffer.from(value, "base64"),
      cipher = createDecipheriv(
        "aes-256-gcm",
        this.options.key,
        data.subarray(0, 12),
      );
    cipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([
      cipher.update(data.subarray(28)),
      cipher.final(),
    ]).toString("utf8");
  }
  private describe(workspaceId: string, plugin: PluginDefinition): PluginAdminSettings {
    const stored = this.stored(workspaceId, plugin);
    // Settings name the service as the workspace calls it: Octomerge base URL.
    const { id, name, description, fields } = withPluginName(plugin, this.displayName(plugin, stored.values));
    return {
      id,
      name,
      description,
      fields,
      enabled: stored.enabled,
      members: this.members(workspaceId, plugin.id),
      values: stored.values,
      hasSecrets: Object.fromEntries(
        fields
          .filter((f) => f.type === "secret")
          .map((f) => [f.name, !!stored.secrets[f.name]]),
      ),
      status: this.statuses.get(instance(workspaceId, id)) ?? {
        state: stored.enabled ? "starting" : "disabled",
      },
    };
  }
  /** What a workspace with these settings calls the plugin's service. */
  private displayName(plugin: PluginDefinition, values: Record<string, unknown>): string {
    return plugin.displayName?.(values) ?? plugin.name;
  }
  /** A workspace's plugins as its managers see them: values, secret presence and status, never secrets. */
  settings(workspaceId: string): PluginAdminSettings[] {
    return this.plugins.map((plugin) => this.describe(workspaceId, plugin));
  }
  /** Who in the workspace gets the plugin while it is enabled: every member until an administrator selects some. */
  private members(workspaceId: string, pluginId: string): PluginMembers {
    const row = this.db.query("SELECT memberScope FROM workspace_plugin_settings WHERE workspaceId=? AND pluginId=?")
      .get(workspaceId, pluginId) as { memberScope: PluginMembers["scope"] } | null;
    if (row?.memberScope !== "selected") return { scope: "all", userIds: [] };
    const rows = this.db.query("SELECT userId FROM workspace_plugin_members WHERE workspaceId=? AND pluginId=? ORDER BY userId")
      .all(workspaceId, pluginId) as { userId: string }[];
    return { scope: "selected", userIds: rows.map((member) => member.userId) };
  }
  /**
   * The IDs of the plugins enabled for a person in a workspace: enabled there,
   * for all of its members or with them selected. Callers check that the
   * person may enter the workspace; for the others, a plugin is as if it were off.
   */
  private enabledFor(workspaceId: string, userId: string): Set<string> {
    const rows = this.db.query(`SELECT s.pluginId FROM workspace_plugin_settings s WHERE s.workspaceId=? AND s.enabled=1
      AND (s.memberScope='all' OR EXISTS(SELECT 1 FROM workspace_plugin_members m
        WHERE m.workspaceId=s.workspaceId AND m.pluginId=s.pluginId AND m.userId=?))`)
      .all(workspaceId, userId) as { pluginId: string }[];
    return new Set(rows.map((row) => row.pluginId));
  }
  /** The plugins enabled for the user in their current workspace, with their explicitly public fields. */
  publicSettings(user: User): PluginPublicSettings[] {
    const workspaceId = workspaceIdFor(user);
    const enabled = this.enabledFor(workspaceId, user.id);
    return this.plugins.flatMap((plugin) => {
      if (!enabled.has(plugin.id)) return [];
      const stored = this.stored(workspaceId, plugin);
      const values: Record<string, unknown> = {};
      for (const field of plugin.fields)
        if (
          field.type !== "secret" &&
          plugin.publicFields?.includes(field.name)
        ) {
          values[field.name] =
            field.type === "project-table"
              ? (
                  (stored.values[field.name] as { projectId: string }[]) ?? []
                ).filter((row) =>
                  projectAccess(this.db).canRead(row.projectId, user),
                )
              : stored.values[field.name];
        }
      return [{ id: plugin.id, values }];
    });
  }
  /** Issues never move between workspaces, so an issue's plugins are its workspace's. */
  private issueWorkspace(issueId: string) {
    return (this.db.query("SELECT workspaceId FROM issues WHERE id=?").get(issueId) as { workspaceId: string } | null)?.workspaceId ?? null;
  }
  private finalizeLinks(links: ExternalLink[]): ExternalLink[] {
    links.sort((a, b) => a.pluginId.localeCompare(b.pluginId) || a.externalId.localeCompare(b.externalId));
    const pullKey = (url: string) => {
      const ref = githubPullReference(url);
      return ref ? `${ref.repository}:${ref.number}` : null;
    };
    const githubPulls = new Set(links.filter((link) => link.pluginId === "github")
      .map((link) => pullKey(link.url)).filter((key) => key !== null));
    // Both integrations can report the same PR. Prefer GitHub's directly polled
    // status, but retain the r5d record for when GitHub is disabled (also for
    // the viewer alone) or unavailable in this registry. Session links and
    // reviews of other PRs remain independent.
    return links.filter((link) => {
      if (link.pluginId !== "r5d" || !link.externalId.startsWith("review:")) return true;
      const key = pullKey(link.url);
      return key === null || !githubPulls.has(key);
    });
  }
  /** The links `viewer` sees on an issue: those of the plugins enabled for them in the issue's workspace. */
  links(issueId: string, viewer: Pick<User, "id">): ExternalLink[] {
    const workspaceId = this.issueWorkspace(issueId);
    if (!workspaceId) return [];
    const enabled = this.enabledFor(workspaceId, viewer.id);
    const links = (
      this.db
        .query("SELECT pluginId,externalId,title,url,status,tone FROM plugin_links WHERE issueId=? ORDER BY pluginId,externalId")
        .all(issueId) as ExternalLink[]
    ).filter((link) => link.pluginId !== "r5d" && enabled.has(link.pluginId) && this.plugins.some((p) => p.id === link.pluginId));
    const r5d = enabled.has("r5d") ? this.r5dContext(workspaceId) : null;
    if (r5d) links.push(...r5dLinks(r5d, issueId));
    return this.finalizeLinks(links);
  }
  /** Batched variant of `links()` for a list of issues in one workspace. Avoids
   * per-issue queries for plugin settings, links and manual r5d bindings. */
  linksBatch(issueIds: readonly string[], workspaceId: string, viewer: Pick<User, "id">): Map<string, ExternalLink[]> {
    const result = new Map<string, ExternalLink[]>();
    if (!issueIds.length) return result;
    const enabled = this.enabledFor(workspaceId, viewer.id);
    const registered = new Set(this.plugins.map((plugin) => plugin.id));
    const allowedStored = new Set([...enabled].filter((id) => id !== "r5d" && registered.has(id)));
    const storedByIssue = new Map<string, ExternalLink[]>();
    if (allowedStored.size) {
      const rows = issueIds.length <= 200
        ? this.db.query(
            `SELECT CAST(issueId AS TEXT) AS issueId,pluginId,externalId,title,url,status,tone FROM plugin_links
             WHERE issueId IN (${issueIds.map(() => "?").join(",")}) AND pluginId!='r5d' ORDER BY issueId,pluginId,externalId`,
          ).all(...issueIds) as (ExternalLink & { issueId: string })[]
        : this.db.query(
            `SELECT CAST(l.issueId AS TEXT) AS issueId,l.pluginId,l.externalId,l.title,l.url,l.status,l.tone
             FROM plugin_links l JOIN issues i ON i.id=l.issueId
             WHERE i.workspaceId=? AND l.pluginId!='r5d' ORDER BY l.issueId,l.pluginId,l.externalId`,
          ).all(workspaceId) as (ExternalLink & { issueId: string })[];
      for (const { issueId, ...link } of rows) {
        if (!allowedStored.has(link.pluginId)) continue;
        let list = storedByIssue.get(issueId);
        if (!list) { list = []; storedByIssue.set(issueId, list); }
        list.push(link);
      }
    }
    const r5d = enabled.has("r5d") ? this.r5dContext(workspaceId) : null;
    let batchedR5d: PluginContext | null = null;
    if (r5d) {
      const manualRows = this.db.query(
        "SELECT key,value FROM workspace_plugin_state WHERE workspaceId=? AND pluginId='r5d' AND key LIKE 'manual:%'",
      ).all(workspaceId) as { key: string; value: string }[];
      const manualMap = new Map<string, unknown>();
      for (const row of manualRows) manualMap.set(row.key, JSON.parse(row.value));
      batchedR5d = {
        ...r5d,
        get: (key) => key.startsWith("manual:") ? manualMap.get(key) : r5d.get(key),
      };
    }
    for (const issueId of issueIds) {
      const links = [...(storedByIssue.get(issueId) ?? [])];
      if (batchedR5d) links.push(...r5dLinks(batchedR5d, issueId));
      result.set(issueId, links.length ? this.finalizeLinks(links) : []);
    }
    return result;
  }
  private r5dContext(workspaceId: string, writable = false): PluginContext | null {
    const plugin = this.plugins.find((p) => p.id === "r5d"), run = this.runs.get(instance(workspaceId, "r5d"));
    if (!plugin || !run || this.closed || run.controller.signal.aborted) return null;
    const stored = this.stored(workspaceId, plugin);
    if (!stored.enabled || !stored.values.baseUrl || !stored.values.team || !stored.secrets.apiKey) return null;
    return this.context(workspaceId, plugin, stored, run.controller.signal, !writable, false);
  }
  /** Manual links are kept by the issue's own workspace, with that workspace's r5d
   * plugin, by the people it is enabled for. */
  private r5dIssueContext(workspaceId: string, issueId: string, user: Pick<User, "id">, writable = false): PluginContext {
    if (!this.db.query("SELECT 1 FROM issues WHERE id=? AND workspaceId=?").get(issueId, workspaceId))
      throw new PluginError("Issue not found");
    const context = this.r5dContext(workspaceId, writable);
    if (!context) {
      const plugin = this.plugins.find((p) => p.id === "r5d");
      const name = plugin ? this.displayName(plugin, this.stored(workspaceId, plugin).values) : R5D_DEFAULT_NAME;
      throw new PluginError(`Enable and configure the ${name} plugin in this workspace's settings to manage links`);
    }
    if (!this.enabledFor(workspaceId, user.id).has("r5d"))
      throw new PluginError(`The ${context.name} plugin is not enabled for you in this workspace. A workspace administrator can enable it for you under Workspace settings → Plugins.`);
    return context;
  }
  r5dManualLinks(workspaceId: string, issueId: string, user: Pick<User, "id">): R5dManualLink[] {
    return r5dManualLinks(this.r5dIssueContext(workspaceId, issueId, user), issueId);
  }
  /** The r5d service and team a workspace's plugin follows: public settings of the members it is enabled for. */
  r5dService(workspaceId: string, user: Pick<User, "id">): { baseUrl: string; team: string } | null {
    const context = this.enabledFor(workspaceId, user.id).has("r5d") ? this.r5dContext(workspaceId) : null;
    return context ? { baseUrl: String(context.values.baseUrl), team: String(context.values.team) } : null;
  }
  changeR5dManualLink(workspaceId: string, issueId: string, target: R5dLinkTarget, remove: boolean, user: Pick<User, "id">): R5dManualLink[] {
    return changeR5dManualLink(this.r5dIssueContext(workspaceId, issueId, user, true), issueId, target, remove);
  }
  /**
   * Sharing a session in r5d reaches Threadline through the team feed a few
   * seconds later. An agent that shares its session and links it at once
   * should not have to retry, so wait briefly for the session to appear;
   * not at all for someone the plugin is not enabled for, who cannot link it.
   */
  async waitForR5dSession(workspaceId: string, sessionId: string, user: Pick<User, "id">): Promise<void> {
    if (!this.enabledFor(workspaceId, user.id).has("r5d")) return;
    const deadline = Date.now() + (this.options.r5dShareWaitMs ?? 15_000);
    for (;;) {
      const context = this.r5dContext(workspaceId);
      if (!context || r5dSessionShared(context, sessionId) || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, Math.min(500, Math.max(0, deadline - Date.now()))));
    }
  }
  /**
   * The MCP contributions of plugins enabled for the user in any workspace they
   * can enter, in registry order. Tools choose their workspace per call, and REST
   * refuses workspaces whose plugin is off, or not enabled for the user.
   */
  mcp(user: Pick<User, "id" | "role">): { instructions: string[]; tools: PluginMcpTool[] } {
    if (this.closed) return { instructions: [], tools: [] };
    const ids = new Set((this.db.query(`SELECT DISTINCT s.pluginId FROM workspace_plugin_settings s WHERE s.enabled=1
      AND (?='admin' OR EXISTS(SELECT 1 FROM workspace_members m WHERE m.workspaceId=s.workspaceId AND m.userId=?))
      AND (s.memberScope='all' OR EXISTS(SELECT 1 FROM workspace_plugin_members p
        WHERE p.workspaceId=s.workspaceId AND p.pluginId=s.pluginId AND p.userId=?))`)
      .all(user.role, user.id, user.id) as { pluginId: string }[]).map((row) => row.pluginId));
    const enabled = this.plugins.filter((plugin) => ids.has(plugin.id));
    return {
      instructions: enabled.flatMap((plugin) => plugin.mcpInstructions ? [plugin.mcpInstructions] : []),
      tools: enabled.flatMap((plugin) => plugin.mcpTools ?? []),
    };
  }
  /** Callers check that `actor` may administer the workspace; only the bound automation actor can poll. */
  async poll(workspaceId: string, pluginId: string, actor: User) {
    const plugin = this.plugins.find(p => p.id === pluginId), run = this.runs.get(instance(workspaceId, pluginId));
    if (!plugin?.repositories) throw new PluginError(plugin ? `The ${plugin.name} plugin has no checks to run` : "Plugin unavailable");
    if (!run || this.closed) throw new PluginError(`${plugin.name} plugin unavailable`);
    const context = this.context(workspaceId, plugin, this.stored(workspaceId, plugin), run.controller.signal);
    if (context.get("actorId") !== actor.id) throw new PluginError(`Save the ${plugin.name} settings to bind automation to your account first`);
    await plugin.repositories.poll(context);
    return { ok: true };
  }
  /**
   * Save one workspace's settings of a plugin. Callers check that `actor` may
   * administer the workspace; `authorize` repeats that check after the
   * asynchronous settings check, immediately before saving.
   */
  update(workspaceId: string, id: string, input: unknown, actor: User, authorize: () => void = () => {}): Promise<PluginAdminSettings> {
    const key = instance(workspaceId, id);
    const previous = this.updates.get(key) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => this.apply(workspaceId, id, input, actor, authorize));
    this.updates.set(key, next);
    return next;
  }
  private async apply(workspaceId: string, id: string, input: unknown, actor: User, authorize: () => void) {
    const plugin = this.plugins.find((p) => p.id === id);
    if (!plugin || this.closed) throw new PluginError("Plugin unavailable");
    if (!input || typeof input !== "object")
      throw new PluginError("Invalid plugin settings");
    const data = input as { enabled: unknown; values: unknown; members?: unknown };
    if (Object.keys(input).some((key) => !["enabled", "values", "members"].includes(key)))
      throw new PluginError("Unknown plugin setting");
    if (
      typeof data.enabled !== "boolean" ||
      !data.values ||
      typeof data.values !== "object" ||
      Array.isArray(data.values)
    )
      throw new PluginError("Invalid plugin settings");
    // Omitted members keep the saved selection, as for clients before it existed.
    const members = data.members === undefined ? undefined : pluginMembers(data.members);
    const requireMembers = () => {
      for (const userId of members?.userIds ?? [])
        if (!this.db.query("SELECT 1 FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, userId))
          throw new PluginError("Unknown workspace member");
    };
    requireMembers();
    const supplied = data.values as Record<string, unknown>,
      old = this.stored(workspaceId, plugin);
    if (
      Object.keys(supplied).some(
        (name) => !plugin.fields.some((f) => f.name === name),
      )
    )
      throw new PluginError("Unknown plugin setting");
    const values = { ...plugin.defaults, ...old.values },
      secrets = { ...old.secrets };
    for (const field of plugin.fields) {
      const value =
        supplied[field.name] ??
        (field.type === "secret" ? "" : values[field.name]);
      if (field.type === "project-table") {
        if (!Array.isArray(value) || value.length > 1000)
          throw new PluginError("Invalid project mappings");
        const seen = new Set<string>();
        values[field.name] = value.map((row) => {
          if (
            !row ||
            typeof row !== "object" ||
            typeof row.projectId !== "string" ||
            seen.has(row.projectId) ||
            // Only this workspace's projects can be mapped.
            !this.db
              .query("SELECT 1 FROM projects WHERE id=? AND workspaceId=?")
              .get(row.projectId, workspaceId)
          )
            throw new PluginError("Invalid project mapping");
          if (
            Object.keys(row).some(
              (key) =>
                key !== "projectId" &&
                !field.columns?.some((column) => column.name === key),
            )
          )
            throw new PluginError("Unknown project mapping field");
          seen.add(row.projectId);
          const clean: Record<string, string> = { projectId: row.projectId };
          for (const column of field.columns ?? []) {
            if (
              typeof row[column.name] !== "string" ||
              !row[column.name].trim() ||
              row[column.name].length > 2048
            )
              throw new PluginError("Invalid project mapping");
            if (column.type === "url") safeUrl(row[column.name]);
            clean[column.name] = row[column.name].trim();
          }
          return clean;
        });
      } else {
        if (
          typeof value !== "string" ||
          value.length > (field.type === "secret" ? 16384 : 2048)
        )
          throw new PluginError("Invalid plugin field");
        if (field.maxLength !== undefined && value.trim().length > field.maxLength)
          throw new PluginError(`${field.label.replaceAll("{name}", () => plugin.name)}: at most ${field.maxLength} characters`);
        if (field.type === "secret") {
          if (value) secrets[field.name] = this.encrypt(value);
        } else {
          values[field.name] = value.trim();
          if (value && field.type === "url")
            serviceUrl(value, this.options.allowInsecureLocalhost);
          if (
            field.type === "select" &&
            !field.options?.some((o) => o.value === value)
          )
            throw new PluginError("Invalid selection");
        }
        if (
          data.enabled &&
          field.required &&
          !(field.type === "secret" ? secrets[field.name] : values[field.name])
        )
          throw new PluginError("Required plugin field missing");
      }
    }
    for (const bound of plugin.boundSecrets ?? [])
      if (old.secrets[bound.secret] && bound.settings.some((name) => values[name] !== old.values[name]) && !supplied[bound.secret])
        throw new PluginError(bound.message(this.displayName(plugin, values)));
    if (plugin.repositories) {
      const mappings = plugin.repositories.mappings(values);
      values.projects = mappings;
      // The saving administrator becomes the automation actor, with their own access to each mapped project.
      if (data.enabled) for (const mapping of mappings) automationActor(this.db, actor.id, workspaceId, mapping.projectId, plugin.name);
    }
    const controller = new AbortController();
    const stored = { enabled: data.enabled, values, secrets };
    if (data.enabled && plugin.check) {
      this.checks.add(controller);
      try {
        await plugin.check(
          this.context(workspaceId, plugin, stored, controller.signal, true),
        );
      } catch (error) {
        throw error instanceof PluginError
          ? error
          : new PluginError("Plugin settings check failed");
      } finally {
        this.checks.delete(controller);
        controller.abort();
      }
    }
    if (this.closed) throw new PluginError("Plugin unavailable");
    // Authority and membership may have changed during the check. From here on nothing awaits.
    authorize();
    requireMembers();
    this.stop(workspaceId, id);
    this.db.transaction(() => {
      if (plugin.repositories) {
        const state = (key: string) => {
          const row = this.db.query("SELECT value FROM workspace_plugin_state WHERE workspaceId=? AND pluginId=? AND key=?").get(workspaceId, id, key) as { value: string } | null;
          return row ? JSON.parse(row.value) : undefined;
        };
        const set = (key: string, value: unknown) => this.db.query("INSERT INTO workspace_plugin_state VALUES (?,?,?,?) ON CONFLICT(workspaceId,pluginId,key) DO UPDATE SET value=excluded.value").run(workspaceId, id, key, JSON.stringify(value));
        const prior = state("mappingStarts") ?? {}, starts: Record<string, string> = {};
        for (const mapping of plugin.repositories.mappings(values)) {
          const key = plugin.repositories.activationKey(mapping, values);
          starts[key] = prior[key] ?? new Date().toISOString();
        }
        set("mappingStarts", starts);
        set("actorId", actor.id);
      }
      this.db
        .query(
          "INSERT INTO workspace_plugin_settings (workspaceId,pluginId,enabled,value,secrets) VALUES (?,?,?,?,?) ON CONFLICT(workspaceId,pluginId) DO UPDATE SET enabled=excluded.enabled,value=excluded.value,secrets=excluded.secrets",
        )
        .run(
          workspaceId,
          id,
          Number(data.enabled),
          JSON.stringify(values),
          JSON.stringify(secrets),
        );
      if (members) {
        this.db.query("UPDATE workspace_plugin_settings SET memberScope=? WHERE workspaceId=? AND pluginId=?").run(members.scope, workspaceId, id);
        this.db.query("DELETE FROM workspace_plugin_members WHERE workspaceId=? AND pluginId=?").run(workspaceId, id);
        const add = this.db.query("INSERT INTO workspace_plugin_members (workspaceId,pluginId,userId) VALUES (?,?,?)");
        for (const userId of members.userIds) add.run(workspaceId, id, userId);
      }
      if (
        plugin.id === "r5d" &&
        (values.baseUrl !== old.values.baseUrl ||
          values.team !== old.values.team)
      ) {
        this.db.query("DELETE FROM plugin_links WHERE pluginId=? AND issueId IN (SELECT id FROM issues WHERE workspaceId=?)").run(id, workspaceId);
        this.db.query("DELETE FROM workspace_plugin_state WHERE workspaceId=? AND pluginId=?").run(workspaceId, id);
        this.r5dFeeds.delete(workspaceId);
      }
    })();
    this.statuses.set(instance(workspaceId, id), { state: "disabled" });
    if (data.enabled) this.start(workspaceId, plugin);
    return this.describe(workspaceId, plugin);
  }
  private context(
    workspaceId: string,
    plugin: PluginDefinition,
    stored: Stored,
    signal: AbortSignal,
    readOnly = false,
    includeSecrets = true,
  ): PluginContext {
    const active = () => {
      if (signal.aborted || this.closed) throw new Error("Plugin stopped");
    };
    const writable = () => {
      active();
      if (readOnly)
        throw new Error("Settings checks cannot change plugin state");
    };
    const feed = (key: string) => plugin.id === "r5d" && key === "feed";
    const context: PluginContext = {
      workspaceId,
      name: this.displayName(plugin, stored.values),
      values: {
        ...stored.values,
        ...Object.fromEntries(
          (includeSecrets ? Object.entries(stored.secrets) : []).map(([k, v]) => [k, this.decrypt(v)]),
        ),
      },
      signal,
      baseUrl: this.options.baseUrl,
      allowInsecureLocalhost: this.options.allowInsecureLocalhost,
      get: (key) => {
        active();
        const cached = feed(key) ? this.r5dFeeds.get(workspaceId) : undefined;
        if (cached) return cached.value;
        const row = this.db
          .query("SELECT value FROM workspace_plugin_state WHERE workspaceId=? AND pluginId=? AND key=?")
          .get(workspaceId, plugin.id, key) as { value: string } | null;
        const value: unknown = row ? JSON.parse(row.value) : undefined;
        if (feed(key)) this.r5dFeeds.set(workspaceId, { value });
        return value;
      },
      set: (key, value) => {
        writable();
        // An identical value is not rewritten: plugins save their state after
        // every poll (the r5d feed after each long poll), and most polls change
        // nothing. That keeps the parsed feed and its index cached as well.
        const { changes } = this.db
          .query(
            "INSERT INTO workspace_plugin_state VALUES (?,?,?,?) ON CONFLICT(workspaceId,pluginId,key) DO UPDATE SET value=excluded.value WHERE workspace_plugin_state.value IS NOT excluded.value",
          )
          .run(workspaceId, plugin.id, key, JSON.stringify(value));
        if (changes && feed(key)) this.r5dFeeds.delete(workspaceId);
      },
      resolveIssue: (workspaceSlug, number) => {
        active();
        const row = this.db.query("SELECT CAST(i.id AS TEXT) AS id FROM issues i JOIN workspaces w ON w.id=i.workspaceId WHERE w.slug=? AND i.number=? AND i.workspaceId=?")
          .get(workspaceSlug, number, workspaceId) as { id: string } | null;
        return row?.id ?? null;
      },
      putLink: (issueId, link) => {
        writable();
        safeUrl(link.url);
        if (
          !["neutral", "info", "success", "warning", "danger"].includes(
            link.tone,
          )
        )
          throw new PluginError("Invalid link tone");
        // Only this workspace's issues; another workspace's issue is skipped.
        // Refreshing an unchanged link writes nothing.
        this.db
          .query(
            "INSERT INTO plugin_links SELECT ?,id,?,?,?,?,? FROM issues WHERE id=? AND workspaceId=? ON CONFLICT(pluginId,issueId,externalId) DO UPDATE SET title=excluded.title,url=excluded.url,status=excluded.status,tone=excluded.tone WHERE plugin_links.title IS NOT excluded.title OR plugin_links.url IS NOT excluded.url OR plugin_links.status IS NOT excluded.status OR plugin_links.tone IS NOT excluded.tone",
          )
          .run(
            plugin.id,
            link.externalId,
            link.title,
            link.url,
            link.status,
            link.tone,
            issueId,
            workspaceId,
          );
      },
      removeLinks: (externalId) => {
        writable();
        if (externalId === undefined)
          this.db
            .query("DELETE FROM plugin_links WHERE pluginId=? AND issueId IN (SELECT id FROM issues WHERE workspaceId=?)")
            .run(plugin.id, workspaceId);
        else
          this.db
            .query("DELETE FROM plugin_links WHERE pluginId=? AND externalId=? AND issueId IN (SELECT id FROM issues WHERE workspaceId=?)")
            .run(plugin.id, externalId, workspaceId);
      },
      transaction: (fn) => {
        writable();
        this.db.transaction(fn)();
      },
      status: (state, error) => {
        writable();
        this.statuses.set(instance(workspaceId, plugin.id), { state, ...(error ? { error } : {}) });
      },
    };
    if (plugin.id === "github" && !readOnly) context.github = githubStorage(this.db, context);
    if (plugin.id === "gitmcp" && !readOnly) context.gitmcp = gitmcpStorage(this.db, context);
    return context;
  }
  private failure(workspaceId: string, id: string) {
    this.statuses.set(instance(workspaceId, id), {
      state: "error",
      error: "Plugin failed; check configuration and try saving again.",
    });
    console.error(`Plugin ${id}: operation failed`); // Never log exceptions, request bodies or credentials.
  }
  private start(workspaceId: string, plugin: PluginDefinition) {
    const controller = new AbortController();
    this.statuses.set(instance(workspaceId, plugin.id), { state: "running" });
    const done = Promise.resolve()
      .then(() => {
        if (!controller.signal.aborted && !this.closed)
          return plugin.task?.(
            this.context(workspaceId, plugin, this.stored(workspaceId, plugin), controller.signal),
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) this.failure(workspaceId, plugin.id);
      });
    this.runs.set(instance(workspaceId, plugin.id), { controller, done });
  }
  private stop(workspaceId: string, id: string) {
    const key = instance(workspaceId, id), run = this.runs.get(key);
    if (run) {
      run.controller.abort();
      this.runs.delete(key);
      // A noncooperative first-party task cannot block settings/close. Every
      // retained context is invalidated synchronously before a replacement starts.
      void run.done;
    }
  }
  /** Called only after the application's content transaction commits. Only the
   * plugins of the issue's own workspace observe it. */
  emit(event: PluginEvent): void {
    if (this.closed) return;
    const workspaceId = this.issueWorkspace(event.issueId);
    if (!workspaceId) return;
    for (const plugin of this.plugins) {
      const run = this.runs.get(instance(workspaceId, plugin.id));
      if (!run || !plugin.hook) continue;
      void Promise.resolve()
        .then(() => {
          if (!run.controller.signal.aborted)
            return plugin.hook!(
              event,
              this.context(workspaceId, plugin, this.stored(workspaceId, plugin), run.controller.signal),
            );
        })
        .catch(() => {
          if (!run.controller.signal.aborted) this.failure(workspaceId, plugin.id);
        });
    }
  }
  async close() {
    this.closed = true;
    for (const controller of this.checks) controller.abort();
    for (const run of this.runs.values()) {
      run.controller.abort();
      void run.done;
    }
    this.runs.clear();
  }
}
