export type PluginField = {
  name: string;
  label: string;
  type: "text" | "url" | "select" | "secret" | "project-table";
  options?: { value: string; label: string }[];
  columns?: { name: string; label: string; type: "text" | "url" }[];
  required?: boolean;
  description?: string;
  /** Shown in an empty field, such as the value a blank setting stands for. */
  placeholder?: string;
  /** The longest value saving accepts, below the default limit. */
  maxLength?: number;
};
export type PluginMetadata = {
  id: string;
  /** What people call the plugin. Its description and field texts write it as
   * `{name}`, so a workspace that renames the plugin's service (r5d's Display
   * name) sees its own name there: see withPluginName. */
  name: string;
  description: string;
  fields: PluginField[];
};
/** A plugin's texts with `{name}` filled in: what people call it where they see them. */
export function withPluginName(plugin: PluginMetadata, name: string): PluginMetadata {
  // A function replacement keeps `$` patterns in the name literal.
  const fill = (text: string) => text.replaceAll("{name}", () => name);
  return {
    id: plugin.id,
    name,
    description: fill(plugin.description),
    fields: plugin.fields.map((field) => ({
      ...field,
      label: fill(field.label),
      ...(field.description === undefined ? {} : { description: fill(field.description) }),
      ...(field.columns ? { columns: field.columns.map((column) => ({ ...column, label: fill(column.label) })) } : {}),
    })),
  };
}
/** What Threadline calls the service of the r5d plugin unless a workspace's
 * Display name setting names it otherwise: r5d's product name. */
export const R5D_DEFAULT_NAME = "Octomerge";
/** The longest Display name the r5d plugin accepts. */
export const R5D_NAME_MAX_LENGTH = 40;
/**
 * What a workspace calls the service its r5d plugin connects to, wherever people
 * see it: buttons, menus, dialogs, badges, settings and messages, such as
 * **Implement with Octomerge**. That is the plugin's Display name setting, or
 * Octomerge when it is blank. The plugin keeps its ID, `r5d`, in API paths, stored
 * settings and data. Its MCP tools are `otti_…` and its CLI commands `plugin otti`,
 * after Octomerge's CLI.
 */
export function r5dDisplayName(values?: Record<string, unknown> | null): string {
  const value = values?.displayName;
  const name = typeof value === "string" ? value.replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
  return name && name.length <= R5D_NAME_MAX_LENGTH ? name : R5D_DEFAULT_NAME;
}
export type PluginAdminSettings = PluginMetadata & {
  /** This workspace's configuration of the plugin. */
  enabled: boolean;
  /** Who in the workspace gets the plugin while it is enabled. */
  members: PluginMembers;
  values: Record<string, unknown>;
  hasSecrets: Record<string, boolean>;
  status: { state: string; error?: string };
};
/**
 * Who in a workspace gets a plugin the workspace has enabled: every member
 * (`all`, how every plugin starts), or only the members in `userIds`
 * (`selected`, which may be none). For the others the plugin is as if it were
 * off: no buttons, menus or badges, CLI commands, MCP tools or plugin routes.
 * Its background work (the Octomerge feed, GitHub's and git-mcp's merge automation) still
 * runs for the whole workspace. `userIds` is empty for `all`.
 */
export type PluginMembers = { scope: "all" | "selected"; userIds: string[] };
/** The most members a plugin can be enabled for one by one. */
export const PLUGIN_MEMBERS_LIMIT = 1000;
export type PluginPublicSettings = {
  id: string;
  values: Record<string, unknown>;
};
export type ExternalLink = {
  pluginId: string;
  externalId: string;
  title: string;
  url: string;
  status: string | null;
  tone: "neutral" | "info" | "success" | "warning" | "danger";
  /** `branch`: every shared session on a branch; `session`: one session and its
   * sub-sessions. `serviceName` is what the issue's workspace calls the r5d
   * service, such as Octomerge (see r5dDisplayName); links of earlier releases lack it. */
  r5d?: { kind: "branch" | "session"; serviceName?: string; sessions: R5dSessionLink[] };
};
/** Issues per `GET /api/issues/external-links?ids=…` request. */
export const EXTERNAL_LINKS_BATCH_LIMIT = 200;
/** That route's response: the links of each readable issue, and the requested
 * issues that do not exist or that the caller cannot read. */
export type ExternalLinksBatch = { links: Record<string, ExternalLink[]>; missing: string[] };
export type R5dSessionLink = {
  id: string;
  title: string;
  url: string;
  status: string;
  tone: ExternalLink["tone"];
  parentSessionId: string | null;
};
export type R5dManualLink = {
  url: string;
  kind: "session" | "branch";
  title: string;
  available: boolean;
};
/**
 * How r5d shows a Threadline issue on a session: the badge attributes of an
 * r5d work item. r5d renders them as given (`label` where there is room,
 * `shortLabel` in compact rows, `title` as the tooltip) and never interprets
 * the tracker; integrations find their sessions by `url`.
 */
export type R5dWorkItem = {
  url: string;
  label: string;
  shortLabel: string;
  title: string;
  icon: "issue";
};
export function r5dIssueWorkItem(issue: { url: string; workspaceSlug: string; number: number; title: string }): R5dWorkItem {
  return {
    url: issue.url,
    label: `${issue.workspaceSlug}!${issue.number}`,
    shortLabel: `!${issue.number}`,
    title: issue.title.slice(0, 500),
    icon: "issue",
  };
}
export type PluginEvent = {
  type:
    | "issue.created"
    | "issue.updated"
    | "issue.closed"
    | "issue.reopened"
    | "comment.created"
    | "comment.updated"
    | "card.moved";
  issueId: string;
  actorId: string;
  commentId?: string;
};
/** The compiled first-party registry's browser-safe metadata. Each workspace
 * enables and configures its own copy. Never include credentials here. */
export const pluginRegistry: PluginMetadata[] = [
  {
    id: "github", name: "GitHub",
    description: "Link GitHub pull requests from Threadline issues and comments, track their status, and close issues on resolving default-branch merges in mapped projects. Saving binds automation to your workspace permissions.",
    fields: [
      { name: "token", label: "GitHub read-only personal access token", type: "secret", required: true },
      { name: "projects", label: "Repository mappings", type: "project-table", columns: [
        { name: "repository", label: "GitHub repository (owner/repo)", type: "text" },
      ] },
    ],
  },
  {
    // git-mcp (https://github.com/ricsam/git-mcp) is self-hosted: each workspace names its server.
    // The ID has no dash, like every plugin ID; its CLI commands are threadline plugin git-mcp.
    id: "gitmcp", name: "git-mcp",
    description: "Link git-mcp merge and pull requests from Threadline issues and comments, track their status, and close issues on resolving default-branch merges in mapped projects. Needs git-mcp 0.3.0 or newer. Saving binds automation to your workspace permissions.",
    fields: [
      {
        name: "baseUrl", label: "git-mcp base URL", type: "url", required: true, placeholder: "https://git.example.com",
        description: "The address people open git-mcp at (its BASE_URL), without a path. Links and Closed by directives use it.",
      },
      {
        name: "token", label: "git-mcp read-only personal access token", type: "secret", required: true,
        description: "A personal access token with only the read scope, of a git-mcp user who can read every mapped repository. Changing the base URL requires entering it again.",
      },
      { name: "projects", label: "Repository mappings", type: "project-table", columns: [
        { name: "repository", label: "git-mcp repository (namespace/name)", type: "text" },
      ] },
    ],
  },
  {
    // People know r5d as Octomerge; the plugin keeps its ID.
    id: "r5d",
    name: R5D_DEFAULT_NAME,
    description: "Implement issues with {name} and follow shared team sessions. Sharing is chosen for each launch in {name}, not here. Threadline shows status only while the session is shared with this team. Its CLI commands are threadline plugin otti, and its MCP tools otti_links_get, otti_link_add and otti_link_remove.",
    fields: [
      { name: "baseUrl", label: "{name} base URL", type: "url", required: true },
      { name: "team", label: "Team URL name", type: "text", required: true },
      {
        name: "apiKey", label: "Team API key", type: "secret", required: true,
        description: "A team API key (otti_team_…) that a team administrator creates on the team's Integrations page in {name}. Older r5d_team_… keys work while {name} accepts them. Changing the base URL or team requires entering it again.",
      },
      {
        name: "displayName", label: "Display name", type: "text", placeholder: R5D_DEFAULT_NAME, maxLength: R5D_NAME_MAX_LENGTH,
        description: `Optional, up to ${R5D_NAME_MAX_LENGTH} characters. What this workspace calls the service in buttons, menus, dialogs, badges and messages, such as Implement with {name}. Blank shows ${R5D_DEFAULT_NAME}.`,
      },
      {
        name: "launchPrompt", label: "Launch prompt", type: "text",
        description: "Optional, up to 2,048 characters. Use {url} for the issue URL; all other text stays literal. Blank keeps {name}'s default message. Visible to every member of this workspace — do not include secrets.",
      },
      {
        name: "projects",
        label: "Project mappings",
        type: "project-table",
        columns: [
          { name: "remote", label: "Git remote", type: "text" },
          { name: "defaultBranch", label: "Default branch", type: "text" },
        ],
      },
    ],
  },
];
