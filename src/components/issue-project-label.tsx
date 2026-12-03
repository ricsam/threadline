import { Folder } from "lucide-react";
import type { Issue } from "../../shared/types";
import { useWorkspace } from "../lib/workspace";
import "./issue-project-label.css";

/** Use only the projects visible in the current workspace; never resolve hidden names. */
export function IssueProjectLabel({ issue }: { issue: Pick<Issue, "projectId"> }) {
  const { projects } = useWorkspace();
  const name = issue.projectId === null ? "No project" : projects.find(project => project.id === issue.projectId)?.name ?? "Unavailable project";
  // A plain span cannot be named with aria-label, so screen readers get the
  // "Project:" context from visually hidden text instead.
  return <span className="issue-project-label" title={`Project: ${name}`}>
    <Folder size={12} aria-hidden="true" /><span className="sr-only">Project: </span><span>{name}</span>
  </span>;
}
