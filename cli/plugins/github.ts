import { findProjects, listMappings } from "./remotes";
import type { CliPlugin } from "./types";

/** The GitHub plugin's commands: its repository mappings, and the project of a repository. */
type Mapping = { projectId: string; repository: string };
function mappings(settings: Record<string, unknown> | null): Mapping[] {
  const rows = Array.isArray(settings?.projects) ? settings.projects as unknown[] : [];
  return rows.filter((row): row is Mapping => !!row && typeof row === "object"
    && typeof (row as Mapping).projectId === "string" && typeof (row as Mapping).repository === "string")
    .map((row) => ({ projectId: row.projectId, repository: row.repository.toLowerCase() }));
}
const repository = { header: "REPOSITORY", cell: (mapping: Mapping) => mapping.repository };
const hint = "threadline plugin github mappings lists the repository mappings you can read.";

export const githubCli: CliPlugin = {
  id: "github",
  notes: `plugin github project prints the projects whose repository mapping names the GitHub
repository of REMOTE, or of any remote of the git checkout in the current directory, and
fails (exit 1) when none does; plugin github mappings lists every mapping you can read.`,
  commands: [
    {
      name: "project",
      synopsis: "[REMOTE]",
      summary: "The projects a GitHub repository maps to: REMOTE, or the remotes of the git checkout in the current directory.",
      spec: { args: [0, 1], usage: "plugin github project takes at most one remote." },
      tabular: true,
      needsSettings: true,
      run: (context) => findProjects(context, {
        mappings: mappings(context.settings),
        matches: (mapping, key) => key.host === "github.com" && key.path === mapping.repository,
        columns: [repository],
        hint,
      }),
    },
    {
      name: "mappings",
      synopsis: "",
      summary: "Every repository mapping you can read: each mapped project with its GitHub repository.",
      spec: { args: 0 },
      tabular: true,
      needsSettings: true,
      run: (context) => listMappings(context, mappings(context.settings), [repository], `No repository mappings you can read in workspace ${context.model.workspace}.`),
    },
  ],
};
