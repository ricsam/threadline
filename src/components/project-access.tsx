import type { Project } from "../../shared/types";
import { permissionLabel } from "../../shared/access";
import { ProjectOwnership } from "./project-roles";
import "./project-access.css";

export function ProjectAccessSummary({ project, compact = false }: { project: Project; compact?: boolean }) {
  return <div className="project-access-summary" aria-label="Project permissions">
    <span className="tag">{permissionLabel(project.access)}</span>
    <span>{project.projectRole === "owner" ? "You own this project" : project.projectRole === "editor" ? "You're an editor" : "Managed by workspace permissions"}</span>
    <ProjectOwnership project={project} compact={compact} />
  </div>;
}
