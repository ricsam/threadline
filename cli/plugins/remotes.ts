import { CliError, clean } from "../core";
import { displayRemote, gitRemotes, repositoryArgument, repositoryKey, repositoryText, type OwnerRepository, type RepositoryKey } from "../git";
import type { ProjectRef } from "../model";
import { grid } from "../output";
import type { PluginCommandContext } from "./types";

/** Finding the project that a git remote maps to, for plugins whose settings map
 * repositories to projects. */

/** A repository a lookup checks: a remote of the checkout (name), a remote URL, or a
 * repository typed as HOST/PATH or OWNER/REPO (url null). */
export type CheckedRemote = { name: string | null; url: string | null; key: RepositoryKey | null };
const publicRemote = (remote: CheckedRemote) => ({ name: remote.name, url: remote.url, repository: remote.key ? repositoryText(remote.key) : null });

/** REMOTE is a remote name of the git checkout in the current directory, a remote URL,
 * HOST/PATH or an OWNER/REPO (on GitHub, or where `ownerRepository` says); without it, every
 * remote of that checkout. */
export async function checkedRemotes(argument: string | undefined, ownerRepository?: OwnerRepository): Promise<CheckedRemote[]> {
  if (argument === undefined) {
    const remotes = await gitRemotes();
    if (!remotes) throw new CliError("Not in a git checkout: run it in one, or pass REMOTE (a remote URL or OWNER/REPO).", 2);
    if (!remotes.length) throw new CliError("This git checkout has no remotes: pass REMOTE (a remote URL or OWNER/REPO).", 2);
    return remotes.map((remote) => ({ name: remote.name, url: displayRemote(remote.url), key: remote.key }));
  }
  const url = repositoryKey(argument);
  if (url) return [{ name: null, url: displayRemote(argument), key: url }];
  // A remote of the checkout wins over the same text read as OWNER/REPO.
  const named = (await gitRemotes().catch(() => null))?.find((remote) => remote.name === argument);
  if (named) return [{ name: named.name, url: displayRemote(named.url), key: named.key }];
  const typed = repositoryArgument(argument, ownerRepository);
  if (typed) return [{ name: null, url: null, key: typed }];
  throw new CliError(`${JSON.stringify(argument)} is not a remote of this checkout, a remote URL or OWNER/REPO.`, 2);
}

/** A mapping row of a plugin's project-table setting. */
export type ProjectMapping = { projectId: string };
export type MappedProject<M extends ProjectMapping> = { project: ProjectRef; mapping: M };
/** Mappings with the projects they name; the server sends only mappings of projects the caller can read. */
export async function mappedProjects<M extends ProjectMapping>(context: PluginCommandContext, mappings: M[]): Promise<MappedProject<M>[]> {
  const projects = new Map((await context.model.projects()).map((project) => [project.id, project]));
  return mappings.flatMap((mapping) => {
    const project = projects.get(mapping.projectId);
    return project ? [{ project: context.model.projectRef(project), mapping }] : [];
  });
}
const projectName = (project: ProjectRef) => `${project.name}${project.archived ? " (archived)" : ""}`;
const withoutProject = <M extends ProjectMapping>({ projectId: _, ...rest }: M) => rest;

export type MappingColumn<M> = { header: string; cell: (mapping: M) => string };
/** `plugin ID mappings`: every mapping the caller can read, as a table or JSON. */
export async function listMappings<M extends ProjectMapping>(context: PluginCommandContext, mappings: M[], columns: MappingColumn<M>[], empty: string) {
  const rows = await mappedProjects(context, mappings);
  context.out({ workspace: context.model.workspace, mappings: rows.map(({ project, mapping }) => ({ project, ...withoutProject(mapping) })) },
    rows.length ? grid(["PROJECT", ...columns.map((column) => column.header), "NAME"],
      rows.map(({ project, mapping }) => [project.slug, ...columns.map((column) => column.cell(mapping)), projectName(project)]), { noHeaders: context.format.noHeaders })
      : empty);
}

/** `plugin ID project [REMOTE]`: the projects whose mapping names the repository of REMOTE
 * (or of a remote of the checkout). Finding none is a failure (exit 1), so scripts can rely
 * on a found project. */
export async function findProjects<M extends ProjectMapping>(context: PluginCommandContext, options: {
  mappings: M[];
  matches: (mapping: M, repository: RepositoryKey) => boolean;
  columns: MappingColumn<M>[];
  /** How to list the mappings, for the failure message. */
  hint: string;
  /** Where a typed OWNER/REPO is: GitHub unless the plugin's repositories live elsewhere. */
  ownerRepository?: OwnerRepository;
}) {
  const remotes = await checkedRemotes(context.args[0], options.ownerRepository);
  const mapped = await mappedProjects(context, options.mappings);
  const found = remotes.flatMap((remote) => remote.key ? mapped.filter(({ mapping }) => options.matches(mapping, remote.key!)).map((item) => ({ ...item, remote })) : []);
  if (!found.length) {
    const named = remotes.map((remote) => remote.name ? `${remote.name} (${remote.key ? repositoryText(remote.key) : remote.url})` : remote.key ? repositoryText(remote.key) : remote.url);
    throw new CliError(`No project in workspace ${context.model.workspace} maps to ${remotes[0]!.name && context.args[0] === undefined ? `a remote of this checkout: ${named.join(", ")}` : named[0]}. ${options.hint}`, 1);
  }
  context.out({ workspace: context.model.workspace, remotes: remotes.map(publicRemote),
    projects: found.map(({ project, mapping, remote }) => ({ ...project, mapping: withoutProject(mapping), remote: publicRemote(remote) })) },
    grid(["PROJECT", ...options.columns.map((column) => column.header), "REMOTE", "NAME"],
      found.map(({ project, mapping, remote }) => [project.slug, ...options.columns.map((column) => column.cell(mapping)), remote.name ?? clean(remote.url ?? "-"), projectName(project)]),
      { noHeaders: context.format.noHeaders }));
}
