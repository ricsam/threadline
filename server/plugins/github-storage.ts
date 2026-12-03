import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import type { User } from "../../shared/types";
import { projectAccess } from "../project-access";
import { issueSnapshot, recordHistory, recordIssueChange, issueEventTime } from "../history";
import { PluginError, type PluginContext } from "./index";
import type { GitHubMapping, GitHubPull } from "./github";
import { githubPullReference } from "./github-references";
import { markdownReferences } from "../markdown-references";

/**
 * Background automation acts as the administrator who saved the workspace's
 * settings. They must still administer that workspace and, like any member,
 * have Full access to the mapped project: instance administration alone is
 * not an implicit background grant to a workspace's content.
 */
export function githubActor(db: Database, actorId: string, workspaceId: string, projectId: string) {
  const actor = db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(actorId) as User | null;
  const project = db.query("SELECT workspaceId,archivedAt FROM projects WHERE id=?").get(projectId) as { workspaceId: string; archivedAt: string | null } | null;
  if (!actor || !project || project.workspaceId !== workspaceId || project.archivedAt) throw new PluginError("GitHub automation requires an active project of this workspace");
  const membership = db.query("SELECT role FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, actorId) as { role: string } | null;
  if (actor.role !== "admin" && membership?.role !== "admin") throw new PluginError("GitHub automation requires a current workspace administrator");
  const scoped: User = { ...actor, role: "member", workspaceId };
  if (projectAccess(db).level(projectId, scoped) !== "full") throw new PluginError("GitHub automation actor needs explicit Full workspace/project access");
  return scoped;
}
/** A link shows the pull request's own title. A response without one keeps the older "Open PR #12" form. */
export function pullTitle(pull: Pick<GitHubPull, "number" | "title">, status: string) {
  const title = typeof pull.title === "string" ? pull.title.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  return title || `${status} PR #${pull.number}`;
}
export function githubStorage(db: Database, c: PluginContext) {
  const authorize = (projectId: string) => {
    // get() is deliberately called before every mutation: stopped contexts fail closed.
    const actorId = c.get("actorId");
    if (typeof actorId !== "string") throw new PluginError("Save GitHub settings as a workspace administrator first");
    return githubActor(db, actorId, c.workspaceId, projectId);
  };
  const references = (mapping: GitHubMapping, issueId: string | null = null) => {
    authorize(mapping.projectId);
    const rows = db.query(`
      SELECT CAST(i.id AS TEXT) AS issueId,i.body FROM issues i
        WHERE i.projectId=? AND i.isDraft=0 AND (? IS NULL OR i.id=?)
      UNION ALL
      SELECT CAST(i.id AS TEXT) AS issueId,c.body FROM comments c JOIN issues i ON i.id=c.issueId
        WHERE i.projectId=? AND i.isDraft=0 AND (? IS NULL OR i.id=?)
    `).all(mapping.projectId, issueId, issueId, mapping.projectId, issueId, issueId) as { issueId: string; body: string }[];
    // Each poll reads the whole mapped project: reuse the parse shared with the
    // dependency and deadline graphs instead of parsing every body again.
    const workspace = db.query("SELECT slug FROM workspaces WHERE id=?").get(c.workspaceId) as { slug: string } | null;
    if (!workspace) throw new PluginError("GitHub automation requires an active project of this workspace");
    const context = { baseUrl: c.baseUrl, workspaceSlug: workspace.slug };
    const refs = new Map<number, Set<string>>();
    for (const row of rows) for (const ref of markdownReferences(row.body, context).closing) {
      if (ref.repository !== mapping.repository) continue;
      if (!refs.has(ref.number)) refs.set(ref.number, new Set());
      refs.get(ref.number)!.add(row.issueId);
    }
    return refs;
  };
  return {
    authorize,
    issueProject(issueId: string) {
      c.get("actorId"); // A retained, stopped context may not read issue content.
      return (db.query("SELECT projectId FROM issues WHERE id=? AND workspaceId=? AND isDraft=0").get(issueId, c.workspaceId) as { projectId: string | null } | null)?.projectId;
    },
    references,
    linkTargets(mapping: GitHubMapping, issueId: string | null = null) {
      const targets = references(mapping, issueId);
      // Keep saved links up to date even after their original directive is removed.
      const links = db.query(`SELECT CAST(i.id AS TEXT) AS issueId,l.url FROM plugin_links l JOIN issues i ON i.id=l.issueId
        WHERE l.pluginId='github' AND i.projectId=? AND i.isDraft=0 AND (? IS NULL OR i.id=?)`)
        .all(mapping.projectId, issueId, issueId) as { issueId: string; url: string }[];
      for (const link of links) {
        const ref = githubPullReference(link.url);
        if (!ref || ref.repository !== mapping.repository) continue;
        if (!targets.has(ref.number)) targets.set(ref.number, new Set());
        targets.get(ref.number)!.add(link.issueId);
      }
      return targets;
    },
    linkPull(mapping: GitHubMapping, issueId: string, pull: GitHubPull) {
      authorize(mapping.projectId);
      const row = db.query("SELECT projectId,isDraft FROM issues WHERE id=?").get(issueId) as { projectId: string; isDraft: number } | null;
      if (!row || row.projectId !== mapping.projectId || row.isDraft) return;
      const existing = db.query("SELECT status FROM plugin_links WHERE pluginId='github' AND issueId=? AND externalId=?")
        .get(issueId, `pull:${pull.id}`) as { status: string } | null;
      // Re-read after the network request: an edit/move/draft transition must not
      // turn a stale event into a new link or a privileged cross-project write.
      if (!existing && !references(mapping, issueId).has(pull.number)) return;
      const key = `pullUpdated:${issueId}:${pull.id}`, updated = c.get(key);
      if ((typeof updated === "string" && Date.parse(updated) > Date.parse(pull.updated_at)) || (existing?.status === "Merged" && !pull.merged_at)) return;
      const status = pull.merged_at ? "Merged" : pull.state === "closed" ? "Closed" : pull.draft ? "Draft" : "Open";
      c.putLink(issueId, {
        externalId: `pull:${pull.id}`, title: pullTitle(pull, status),
        url: `https://github.com/${mapping.repository}/pull/${pull.number}`, status,
        tone: status === "Merged" ? "success" : status === "Open" ? "info" : "neutral",
      });
      c.set(key, pull.updated_at);
    },
    closeIssue(mapping: GitHubMapping, issueId: string, pull: GitHubPull) {
      const { number: pullNumber, id: pullId, updated_at: updatedAt } = pull;
      const actor = authorize(mapping.projectId);
      const row = db.query("SELECT projectId,isDraft,closedAt FROM issues WHERE id=?").get(issueId) as { projectId: string; isDraft: number; closedAt: string | null } | null;
      // Never touch drafts (including the actor's own), archived projects or moved issues.
      if (!row || row.projectId !== mapping.projectId || row.isDraft || row.closedAt) return;
      const before = issueSnapshot(db, issueId), time = issueEventTime(db, [issueId]);
      db.query("UPDATE issues SET closedAt=?,closedById=?,closeReason='completed',duplicateOfId=NULL,updatedAt=? WHERE id=?").run(time, actor.id, time, issueId);
      recordIssueChange(db, issueId, actor.id, before, time);
      const url = `https://github.com/${mapping.repository}/pull/${pullNumber}`;
      const comment = `Closed automatically after resolving pull request merged: ${url}`;
      db.query("INSERT INTO comments (id,issueId,authorId,body,createdAt,updatedAt) VALUES (?,?,?,?,?,?)").run(randomUUID(), issueId, actor.id, comment, time, time);
      recordHistory(db, issueId, actor.id, "commented", [{ field: "comment", before: null, after: comment }], time);
      c.putLink(issueId, { externalId: `pull:${pullId}`, title: pullTitle(pull, "Merged"), url, status: "Merged", tone: "success" });
      c.set(`pullUpdated:${issueId}:${pullId}`, updatedAt);
    },
  };
}
