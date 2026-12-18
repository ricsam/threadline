import { CliError } from "../core";
import { findProjects, listMappings } from "./remotes";
import type { CliPlugin } from "./types";

/** The git-mcp plugin's commands: its repository mappings, and the project of a repository on
 * the workspace's git-mcp server. Help and messages spell the plugin git-mcp; its ID, gitmcp, works too. */
type Mapping = { projectId: string; repository: string };
function mappings(settings: Record<string, unknown> | null): Mapping[] {
  const rows = Array.isArray(settings?.projects) ? settings.projects as unknown[] : [];
  return rows.filter((row): row is Mapping => !!row && typeof row === "object"
    && typeof (row as Mapping).projectId === "string" && typeof (row as Mapping).repository === "string")
    .map((row) => ({ projectId: row.projectId, repository: row.repository.toLowerCase() }));
}
/** The host of the workspace's git-mcp server, which its remotes name (HTTPS, and SSH unless the server
 * sets another SSH host). */
function serverHost(settings: Record<string, unknown> | null): string | null {
  try { return new URL(String(settings?.baseUrl ?? "")).hostname.toLowerCase() || null; } catch { return null; }
}
/** A git-mcp repository as someone types it: NAMESPACE/NAME. Namespaces may contain dots. */
const NAMESPACE_REPOSITORY = /^[a-z0-9](?:[a-z0-9]|[._-](?=[a-z0-9])){1,38}\/[a-z0-9_.-]{1,100}$/i;
const repository = { header: "REPOSITORY", cell: (mapping: Mapping) => mapping.repository };
const hint = "threadline plugin git-mcp mappings lists the repository mappings you can read.";

export const gitmcpCli: CliPlugin = {
  id: "gitmcp",
  spelling: "git-mcp",
  aliases: ["gitmcp"],
  notes: `plugin git-mcp project prints the projects whose repository mapping names the git-mcp
repository of REMOTE, or of any remote of the git checkout in the current directory, and
fails (exit 1) when none does. A remote matches when its host is the plugin's git-mcp server
and its path is the mapped NAMESPACE/NAME; a typed OWNER/REPO is a repository on that server.
plugin git-mcp mappings lists every mapping you can read.`,
  commands: [
    {
      name: "project",
      synopsis: "[REMOTE]",
      summary: "The projects a git-mcp repository maps to: REMOTE, or the remotes of the git checkout in the current directory.",
      spec: { args: [0, 1], usage: "plugin git-mcp project takes at most one remote." },
      tabular: true,
      needsSettings: true,
      run: (context) => {
        const host = serverHost(context.settings);
        if (!host) throw new CliError(`The git-mcp plugin of workspace ${context.model.workspace} names no git-mcp server.`, 1);
        return findProjects(context, {
          mappings: mappings(context.settings),
          matches: (mapping, key) => key.host === host && key.path === mapping.repository,
          columns: [repository],
          hint,
          ownerRepository: { host, pattern: NAMESPACE_REPOSITORY },
        });
      },
    },
    {
      name: "mappings",
      synopsis: "",
      summary: "Every repository mapping you can read: each mapped project with its git-mcp repository.",
      spec: { args: 0 },
      tabular: true,
      needsSettings: true,
      run: (context) => listMappings(context, mappings(context.settings), [repository], `No repository mappings you can read in workspace ${context.model.workspace}.`),
    },
  ],
};
