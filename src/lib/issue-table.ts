import type { Issue, Project, User } from "../../shared/types";
import { effectiveDeadlineAt } from "./deadline-time";
import type { IssueBoardLane } from "./issue-board-lanes";
import { defaultIssueFilters, isActiveIssueFilter, matchesIssueFilters, type IssueFilterGroup } from "./issue-filters";
export { issueDateKey } from "./issue-filters";

export type IssueColumn = "number" | "title" | "rank" | "labels" | "tagged" | "creator" | "created" | "project" | "lane" | "state" | "timeLeft" | "deadline";
export interface IssueTableState {
  sort: IssueColumn;
  direction: "ascending" | "descending";
  filters: IssueFilterGroup;
}
export const initialIssueTableState: IssueTableState = {
  sort: "number",
  direction: "ascending",
  filters: defaultIssueFilters,
};

/** Columns whose first sort shows the highest values first, like the most upvoted issues. */
export const descendingFirstColumns: ReadonlySet<IssueColumn> = new Set(["rank"]);

/** Clicking a heading sorts by that column, and clicking it again reverses the order. */
export function nextIssueSort(state: Pick<IssueTableState, "sort" | "direction">, column: IssueColumn): Pick<IssueTableState, "sort" | "direction"> {
  if (state.sort === column) return { sort: column, direction: state.direction === "ascending" ? "descending" : "ascending" };
  return { sort: column, direction: descendingFirstColumns.has(column) ? "descending" : "ascending" };
}

export function hasColumnFilters(state: IssueTableState) {
  return state.filters.conditions.some(isActiveIssueFilter);
}

export function issueTableRows(issues: Issue[], users: User[], state: IssueTableState, projects: Project[] = [], boardLanes: ReadonlyMap<string, IssueBoardLane> = new Map()) {
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const projectName = (issue: Issue) => issue.projectId ? projectNames.get(issue.projectId) || issue.projectId : "No project";
  const names = new Map(users.map((user) => [user.id, user.name]));
  const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  const taggedNames = (issue: Issue) => issue.taggedUserIds.map((id) => names.get(id) || id).sort(compareText).join(", ");
  // A missing value (no lane, project, tags or tagged users) has nothing to sort by:
  // such issues come last in either direction, as missing deadlines do, instead of
  // sorting by their placeholder text ("Not on project board" among the N's).
  const optionalText = (issue: Issue): string | undefined => {
    switch (state.sort) {
      case "lane": return boardLanes.get(issue.id)?.label;
      case "project": return issue.projectId ? projectName(issue) : undefined;
      case "labels": return issue.labels.length ? [...issue.labels].sort(compareText).join(", ") : undefined;
      case "tagged": return issue.taggedUserIds.length ? taggedNames(issue) : undefined;
      default: return undefined;
    }
  };
  const optionalColumn = state.sort === "lane" || state.sort === "project" || state.sort === "labels" || state.sort === "tagged";
  return issues.filter((issue) => matchesIssueFilters(issue, state.filters, { users, lane: boardLanes.get(issue.id)?.value })).sort((a, b) => {
    let comparison: number;
    if (optionalColumn) {
      const left = optionalText(a), right = optionalText(b);
      if (left === undefined && right !== undefined) return 1;
      if (left !== undefined && right === undefined) return -1;
      comparison = left !== undefined && right !== undefined ? compareText(left, right) : 0;
    } else switch (state.sort) {
      case "timeLeft":
      case "deadline": {
        const left = effectiveDeadlineAt(a), right = effectiveDeadlineAt(b);
        // Missing deadlines remain last in either direction.
        if (!left && right) return 1;
        if (left && !right) return -1;
        comparison = left && right ? Date.parse(left) - Date.parse(right) : 0;
        break;
      }
      case "state": comparison = compareText(a.state, b.state); break;
      case "rank": comparison = a.rank - b.rank; break;
      case "title": comparison = compareText(a.title, b.title); break;
      case "creator": comparison = compareText(names.get(a.authorId) || "Unknown user", names.get(b.authorId) || "Unknown user"); break;
      case "created": comparison = Date.parse(a.createdAt) - Date.parse(b.createdAt); break;
      default: comparison = a.number - b.number;
    }
    return (state.direction === "ascending" ? comparison : -comparison) || a.number - b.number || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  });
}
