import type { Issue, Project, User, Workspace } from "../../shared/types";

type DeletableIssue = Pick<Issue, "state" | "authorId" | "projectId">;

/** Whether the signed-in user may delete this issue at all: workspace owners and
 * administrators delete published issues, and authors their own drafts. */
export const mayDeleteIssue = (issue: DeletableIssue, user: Pick<User, "id">, workspace: Pick<Workspace, "canManage"> | null) =>
  issue.state === "draft" ? issue.authorId === user.id : !!workspace?.canManage;

/** Why the issue cannot be deleted now, or null when it can. The server enforces the same rules:
 * published issues of archived projects wait for a restore, but authors delete their own drafts anyway. */
export function issueDeletionBlocker(issue: DeletableIssue, user: Pick<User, "id">, workspace: Pick<Workspace, "canManage"> | null,
  projects: Pick<Project, "id" | "archivedAt">[]): string | null {
  if (!mayDeleteIssue(issue, user, workspace)) return "Only workspace owners and administrators can delete published issues.";
  if (issue.state !== "draft" && issue.projectId && projects.some((project) => project.id === issue.projectId && project.archivedAt))
    return "Restore the archived project before deleting its issues.";
  return null;
}
