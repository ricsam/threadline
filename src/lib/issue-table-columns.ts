import type { IssueColumn } from "./issue-table";

export const issueTableColumns: { key: IssueColumn; label: string; width: number; className: string }[] = [
  { key: "number", label: "Number", width: 88, className: "number-column" },
  // The title takes the room the other columns leave; this is its minimum, below which the table scrolls sideways.
  { key: "title", label: "Issue", width: 380, className: "title-column" },
  // After the title, which stays in view first on narrow screens.
  { key: "rank", label: "Rank", width: 84, className: "rank-column" },
  { key: "timeLeft", label: "Time left", width: 112, className: "time-left-column" },
  { key: "deadline", label: "Deadline", width: 172, className: "deadline-column" },
  { key: "state", label: "State", width: 96, className: "state-column" },
  { key: "project", label: "Project", width: 140, className: "project-column" },
  { key: "lane", label: "Project board lane", width: 156, className: "lane-column" },
  { key: "labels", label: "Tags", width: 208, className: "labels-column" },
  { key: "tagged", label: "Tagged users", width: 144, className: "users-column" },
  { key: "creator", label: "Creator", width: 144, className: "creator-column" },
  { key: "created", label: "Created", width: 116, className: "date-column" },
];

export interface IssueColumnPreference { key: IssueColumn; visible: boolean }

export function defaultIssueColumns(includeProject: boolean): IssueColumnPreference[] {
  return issueTableColumns.filter(({ key }) => includeProject || key !== "project").map(({ key }) => ({ key, visible: key !== "deadline" }));
}

/** Ignore stale/invalid settings and append newly introduced columns. Keep an issue link available. */
export function normalizeIssueColumns(value: unknown, includeProject: boolean): IssueColumnPreference[] {
  const defaults = defaultIssueColumns(includeProject);
  if (!Array.isArray(value)) return defaults;
  const result: IssueColumnPreference[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || !defaults.some(({ key }) => key === item.key) || result.some(({ key }) => key === item.key)) continue;
    result.push({ key: item.key, visible: item.key === "title" || item.visible !== false });
  }
  return [...result, ...defaults.filter(({ key }) => !result.some((item) => item.key === key))];
}

export function moveIssueColumn(columns: IssueColumnPreference[], key: IssueColumn, direction: -1 | 1): IssueColumnPreference[] {
  const from = columns.findIndex((column) => column.key === key);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= columns.length) return columns;
  const next = [...columns];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function issueColumnsStorageKey(userId: string, includeProject: boolean) {
  return `threadline:issue-columns:v1:${encodeURIComponent(userId)}:${includeProject ? "all" : "project"}`;
}
