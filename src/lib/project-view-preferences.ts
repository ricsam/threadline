import type { Project } from "../../shared/types";
import type { ProjectsLayout } from "./project-list";

export type ProjectView = "list" | "board";
type ProjectScope = Pick<Project, "id" | "workspaceId">;

function preferenceKey(userId: string, project: ProjectScope) {
  return `threadline:project-view:v1:${encodeURIComponent(userId)}:${encodeURIComponent(project.workspaceId)}:${encodeURIComponent(project.id)}`;
}

export function loadProjectView(userId: string, project: ProjectScope): ProjectView {
  try {
    return localStorage.getItem(preferenceKey(userId, project)) === "board" ? "board" : "list";
  } catch { return "list"; }
}

export function saveProjectView(userId: string, project: ProjectScope, view: ProjectView) {
  try { localStorage.setItem(preferenceKey(userId, project), view); }
  catch { /* Navigation must remain usable when storage is blocked or full. */ }
}

/** The All projects page's card or table layout, remembered per user and workspace on this device. */
function layoutKey(userId: string, workspaceId: string) {
  return `threadline:projects-layout:v1:${encodeURIComponent(userId)}:${encodeURIComponent(workspaceId)}`;
}

export function loadProjectsLayout(userId: string, workspaceId: string): ProjectsLayout {
  try {
    return localStorage.getItem(layoutKey(userId, workspaceId)) === "table" ? "table" : "cards";
  } catch { return "cards"; }
}

export function saveProjectsLayout(userId: string, workspaceId: string, layout: ProjectsLayout) {
  try { localStorage.setItem(layoutKey(userId, workspaceId), layout); }
  catch { /* The layout still switches for this visit when storage is blocked or full. */ }
}
