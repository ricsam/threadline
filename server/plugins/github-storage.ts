import type { Database } from "bun:sqlite";
import type { PluginContext } from "./index";
import type { GitHubMapping, GitHubPull } from "./github";
import { githubPullReference } from "./github-references";
import { automationActor, changeTitle, repositoryStorage, type CodeHost, type LinkedChange } from "./repository-automation";

/**
 * Background automation acts as the administrator who saved the workspace's
 * settings. They must still administer that workspace and, like any member,
 * have Full access to the mapped project: instance administration alone is
 * not an implicit background grant to a workspace's content.
 */
export function githubActor(db: Database, actorId: string, workspaceId: string, projectId: string) {
  return automationActor(db, actorId, workspaceId, projectId, "GitHub");
}
/** A link shows the pull request's own title. A response without one keeps the older "Open PR #12" form. */
export function pullTitle(pull: Pick<GitHubPull, "number" | "title">, status: string) {
  return changeTitle(pull.title, `${status} PR #${pull.number}`);
}
const github: CodeHost = {
  pluginId: "github", name: "GitHub", externalPrefix: "pull", updatedKey: "pullUpdated",
  directives: (references, mapping) => references.closing.filter((ref) => ref.repository === mapping.repository).map((ref) => ref.number),
  linkNumber(url, mapping) {
    const ref = githubPullReference(url);
    return ref && ref.repository === mapping.repository ? ref.number : null;
  },
};
/** A pull request as the GitHub plugin links it, with the status it shows. */
function linked(mapping: GitHubMapping, pull: GitHubPull, status: LinkedChange["status"]): LinkedChange {
  return {
    id: pull.id, number: pull.number, status, title: pullTitle(pull, status),
    url: `https://github.com/${mapping.repository}/pull/${pull.number}`, updatedAt: pull.updated_at, noun: "pull request",
  };
}
export function githubStorage(db: Database, c: PluginContext) {
  const storage = repositoryStorage(db, c, github);
  return {
    authorize: storage.authorize,
    issueProject: storage.issueProject,
    references: storage.references,
    linkTargets: storage.linkTargets,
    linkPull(mapping: GitHubMapping, issueId: string, pull: GitHubPull) {
      const status = pull.merged_at ? "Merged" : pull.state === "closed" ? "Closed" : pull.draft ? "Draft" : "Open";
      storage.link(mapping, issueId, linked(mapping, pull, status));
    },
    closeIssue(mapping: GitHubMapping, issueId: string, pull: GitHubPull) {
      storage.closeIssue(mapping, issueId, linked(mapping, pull, "Merged"));
    },
  };
}
