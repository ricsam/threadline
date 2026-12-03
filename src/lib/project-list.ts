import type { Project } from "../../shared/types";

/** How the All projects page lays out its projects: cards, or a dense, sortable table. */
export type ProjectsLayout = "cards" | "table";
export type ProjectSortKey = "created" | "name" | "activity" | "open" | "issues";
export type ProjectSortDirection = "asc" | "desc";
export interface ProjectSort { key: ProjectSortKey; direction: ProjectSortDirection }
/** Narrow the list to pinned projects, ones you own or edit, or ones with unfinished work. */
export type ProjectShowFilter = "all" | "pinned" | "mine" | "unfinished";

const sortKeys: ProjectSortKey[] = ["created", "name", "activity", "open", "issues"];
/** The server lists projects oldest first; keep that as the default order. */
export const defaultProjectSort: ProjectSort = { key: "created", direction: "asc" };
/** Names read A–Z first and creation oldest first; counts and activity start with the largest/latest. */
export const defaultSortDirection = (key: ProjectSortKey): ProjectSortDirection => key === "name" || key === "created" ? "asc" : "desc";

export const projectSortOptions: { sort: ProjectSort; label: string }[] = [
  { sort: { key: "created", direction: "asc" }, label: "Oldest first" },
  { sort: { key: "created", direction: "desc" }, label: "Newest first" },
  { sort: { key: "name", direction: "asc" }, label: "Name A–Z" },
  { sort: { key: "name", direction: "desc" }, label: "Name Z–A" },
  { sort: { key: "activity", direction: "desc" }, label: "Recently active" },
  { sort: { key: "activity", direction: "asc" }, label: "Least recently active" },
  { sort: { key: "open", direction: "desc" }, label: "Most unfinished" },
  { sort: { key: "open", direction: "asc" }, label: "Fewest unfinished" },
  { sort: { key: "issues", direction: "desc" }, label: "Most issues" },
  { sort: { key: "issues", direction: "asc" }, label: "Fewest issues" },
];

export const formatProjectSort = (sort: ProjectSort) => `${sort.key}-${sort.direction}`;
export function parseProjectSort(value: string | null): ProjectSort {
  const [key, direction] = (value ?? "").split("-");
  return sortKeys.includes(key as ProjectSortKey) && (direction === "asc" || direction === "desc")
    ? { key: key as ProjectSortKey, direction } : defaultProjectSort;
}
export function parseProjectShow(value: string | null): ProjectShowFilter {
  return value === "pinned" || value === "mine" || value === "unfinished" ? value : "all";
}
/** Clicking the sorted column flips its direction; another column starts in its natural direction. */
export function nextProjectSort(current: ProjectSort, key: ProjectSortKey): ProjectSort {
  return current.key === key
    ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
    : { key, direction: defaultSortDirection(key) };
}

/** `owner` is "" for any owner, "none" for projects without one, or the owner's user ID. */
export interface ProjectListQuery { search: string; owner: string; show: ProjectShowFilter; sort: ProjectSort }

const searchText = (project: Project) => [project.name, project.slug, project.description, project.owner?.name ?? "", ...project.editors.map(editor => editor.name)]
  .join("\n").toLocaleLowerCase();

/** Every whitespace-separated term must appear in the name, slug, description, owner or an editor's name. */
export function matchesProjectSearch(project: Project, search: string) {
  const terms = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = searchText(project);
  return terms.every(term => text.includes(term));
}

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
function compareProjects(a: Project, b: Project, sort: ProjectSort) {
  const flip = sort.direction === "asc" ? 1 : -1;
  switch (sort.key) {
    case "name": return flip * nameCollator.compare(a.name, b.name);
    case "created": return flip * a.createdAt.localeCompare(b.createdAt);
    case "open": return flip * (a.openCount - b.openCount);
    case "issues": return flip * (a.issueCount - b.issueCount);
    case "activity":
      // Projects without visible issue activity always sort last.
      if (!a.lastIssueUpdatedAt || !b.lastIssueUpdatedAt) return Number(!a.lastIssueUpdatedAt) - Number(!b.lastIssueUpdatedAt);
      return flip * a.lastIssueUpdatedAt.localeCompare(b.lastIssueUpdatedAt);
  }
}

export function filterAndSortProjects(projects: Project[], query: ProjectListQuery, pinnedIds: readonly string[]) {
  const pinned = new Set(pinnedIds);
  return projects
    .filter(project => {
      if (query.owner === "none" ? project.ownerId !== null : query.owner && project.ownerId !== query.owner) return false;
      if (query.show === "pinned" && !pinned.has(project.id)) return false;
      if (query.show === "mine" && !project.projectRole) return false;
      if (query.show === "unfinished" && !project.openCount) return false;
      return matchesProjectSearch(project, query.search);
    })
    .sort((a, b) => compareProjects(a, b, query.sort)
      || nameCollator.compare(a.name, b.name) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** Owners of the given projects, for the owner filter, with yourself first. */
export function projectOwners(projects: Project[], userId: string) {
  const owners = new Map<string, string>();
  for (const project of projects) if (project.owner) owners.set(project.owner.id, project.owner.name);
  return [...owners].map(([id, name]) => ({ id, name }))
    .sort((a, b) => Number(b.id === userId) - Number(a.id === userId) || nameCollator.compare(a.name, b.name));
}
