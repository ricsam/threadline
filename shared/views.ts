import type { IssueFilterGroup } from "./issue-filters";

export interface TableViewConfig { filters: IssueFilterGroup; search: string }
export interface SavedTableView extends TableViewConfig { revision: number }

export type ViewPermission = "read" | "write";
export type ViewScope = "all" | "selected";
export interface ViewPermissions {
  viewScope: ViewScope;
  viewPermission: ViewPermission;
  viewIds: string[];
}
export interface ViewSummary {
  id: string;
  workspaceId: string;
  name: string;
  kind: "board" | "canvas" | "table";
  visibility: "private" | "workspace";
  ownerId: string | null;
  access: ViewPermission;
  canManage: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
