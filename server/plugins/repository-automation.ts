import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import type { User } from "../../shared/types";
import { issueReference } from "../../shared/issue-references";
import { projectAccess } from "../project-access";
import { issueSnapshot, recordHistory, recordIssueChange, issueEventTime } from "../history";
import { markdownReferences, type MarkdownReferences } from "../markdown-references";
import { PluginError, type PluginContext } from "./index";

/**
 * What the code-host plugins (GitHub, git-mcp) share: a workspace administrator maps
 * Threadline projects to repositories; `Closed by <change URL>` directives in issues and
 * comments link merge or pull requests and keep their status fresh; and a change merged
 * into a mapped repository's default branch closes the issues it resolves. Background work
 * acts as the administrator who saved the settings, re-authorized before every mutation.
 */
export type RepositoryMapping = { projectId: string; repository: string };

/** A merge or pull request as it is linked on an issue. */
export type LinkedChange = {
  /** The host's stable identity of the change: GitHub's pull ID, git-mcp's change ID. */
  id: string | number;
  number: number;
  status: "Open" | "Draft" | "Closed" | "Merged";
  /** The link's title: the change's own, or a fallback such as "Open PR #12". */
  title: string;
  url: string;
  /** When the host last changed the change; older reports never overwrite newer ones. */
  updatedAt: string;
  /** How the closing comment names it: "pull request" or "merge request". */
  noun: string;
};

/** How one code host names and finds its changes. */
export type CodeHost = {
  /** The plugin's ID: its saved links and state. */
  pluginId: string;
  /** What messages call the service, such as GitHub. */
  name: string;
  /** Link IDs are `${externalPrefix}:${id}`. */
  externalPrefix: string;
  /** Each issue's freshness mark of a change is the state key `${updatedKey}:${issueId}:${id}`. */
  updatedKey: string;
  /** The numbers of the changes in `mapping`'s repository that one body's `Closed by` directives name. */
  directives(references: MarkdownReferences, mapping: RepositoryMapping): number[];
  /** The number of the change a saved link of the plugin points to, when it is in `mapping`'s repository. */
  linkNumber(url: string, mapping: RepositoryMapping): number | null;
};

/**
 * Background automation acts as the administrator who saved the workspace's
 * settings. They must still administer that workspace and, like any member,
 * have Full access to the mapped project: instance administration alone is
 * not an implicit background grant to a workspace's content.
 */
export function automationActor(db: Database, actorId: string, workspaceId: string, projectId: string, name: string) {
  const actor = db.query("SELECT id,name,email,role,createdAt FROM users WHERE id=?").get(actorId) as User | null;
  const project = db.query("SELECT workspaceId,archivedAt FROM projects WHERE id=?").get(projectId) as { workspaceId: string; archivedAt: string | null } | null;
  if (!actor || !project || project.workspaceId !== workspaceId || project.archivedAt) throw new PluginError(`${name} automation requires an active project of this workspace`);
  const membership = db.query("SELECT role FROM workspace_members WHERE workspaceId=? AND userId=?").get(workspaceId, actorId) as { role: string } | null;
  if (actor.role !== "admin" && membership?.role !== "admin") throw new PluginError(`${name} automation requires a current workspace administrator`);
  const scoped: User = { ...actor, role: "member", workspaceId };
  if (projectAccess(db).level(projectId, scoped) !== "full") throw new PluginError(`${name} automation actor needs explicit Full workspace/project access`);
  return scoped;
}

/** A link's title: the change's own, cut to one line of at most 500 characters, or `fallback` without one. */
export function changeTitle(title: unknown, fallback: string) {
  const text = typeof title === "string" ? title.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  return text || fallback;
}

/** The status shown for a change, and its badge tone. */
export const changeTone = (status: LinkedChange["status"]) => status === "Merged" ? "success" as const : status === "Open" ? "info" as const : "neutral" as const;

/** Closing references in a merge or pull request's description: one standalone directive with
 * a canonical Threadline issue URL per line, outside fences/quotes/code. */
export function closingReferences(body: string, baseUrl: string) {
  const refs: { workspaceSlug: string; number: string }[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of body.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1]![0] === fence.char && marker[1]!.length >= fence.length && !marker[2]!.trim()) fence = null;
      continue;
    }
    if (marker && !(marker[1]![0] === "`" && marker[2]!.includes("`"))) {
      fence = { char: marker[1]![0]!, length: marker[1]!.length };
      continue;
    }
    const match = /^(?:closes?|closed|fix(?:es|ed)?|resolv(?:e|es|ed))\s+(\S+?)[.!]?\s*$/i.exec(line);
    if (!match) continue;
    const target = match[1]!;
    try {
      const url = new URL(target), base = new URL(baseUrl);
      if (url.username || url.password || url.search || url.hash) continue;
      if (url.origin === base.origin) {
        const ref = issueReference(url.pathname);
        if (ref) refs.push(ref);
      }
    } catch { /* Not a canonical URL. */ }
  }
  return refs;
}

export function repositoryStorage(db: Database, c: PluginContext, host: CodeHost) {
  const authorize = (projectId: string) => {
    // get() is deliberately called before every mutation: stopped contexts fail closed.
    const actorId = c.get("actorId");
    if (typeof actorId !== "string") throw new PluginError(`Save ${host.name} settings as a workspace administrator first`);
    return automationActor(db, actorId, c.workspaceId, projectId, host.name);
  };
  const references = (mapping: RepositoryMapping, issueId: string | null = null) => {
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
    if (!workspace) throw new PluginError(`${host.name} automation requires an active project of this workspace`);
    const context = { baseUrl: c.baseUrl, workspaceSlug: workspace.slug };
    const refs = new Map<number, Set<string>>();
    for (const row of rows) for (const number of host.directives(markdownReferences(row.body, context), mapping)) {
      if (!refs.has(number)) refs.set(number, new Set());
      refs.get(number)!.add(row.issueId);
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
    /** The changes to refresh, by number, with the issues that show them: directives, and
     * saved links even after their original directive is removed. */
    linkTargets(mapping: RepositoryMapping, issueId: string | null = null) {
      const targets = references(mapping, issueId);
      const links = db.query(`SELECT CAST(i.id AS TEXT) AS issueId,l.url FROM plugin_links l JOIN issues i ON i.id=l.issueId
        WHERE l.pluginId=? AND i.projectId=? AND i.isDraft=0 AND (? IS NULL OR i.id=?)`)
        .all(host.pluginId, mapping.projectId, issueId, issueId) as { issueId: string; url: string }[];
      for (const link of links) {
        const number = host.linkNumber(link.url, mapping);
        if (number === null) continue;
        if (!targets.has(number)) targets.set(number, new Set());
        targets.get(number)!.add(link.issueId);
      }
      return targets;
    },
    link(mapping: RepositoryMapping, issueId: string, change: LinkedChange) {
      authorize(mapping.projectId);
      const row = db.query("SELECT projectId,isDraft FROM issues WHERE id=?").get(issueId) as { projectId: string; isDraft: number } | null;
      if (!row || row.projectId !== mapping.projectId || row.isDraft) return;
      const externalId = `${host.externalPrefix}:${change.id}`;
      const existing = db.query("SELECT status FROM plugin_links WHERE pluginId=? AND issueId=? AND externalId=?")
        .get(host.pluginId, issueId, externalId) as { status: string } | null;
      // Re-read after the network request: an edit/move/draft transition must not
      // turn a stale event into a new link or a privileged cross-project write.
      if (!existing && !references(mapping, issueId).has(change.number)) return;
      const key = `${host.updatedKey}:${issueId}:${change.id}`, updated = c.get(key);
      if ((typeof updated === "string" && Date.parse(updated) > Date.parse(change.updatedAt)) || (existing?.status === "Merged" && change.status !== "Merged")) return;
      c.putLink(issueId, { externalId, title: change.title, url: change.url, status: change.status, tone: changeTone(change.status) });
      c.set(key, change.updatedAt);
    },
    closeIssue(mapping: RepositoryMapping, issueId: string, change: LinkedChange) {
      const actor = authorize(mapping.projectId);
      const row = db.query("SELECT projectId,isDraft,closedAt FROM issues WHERE id=?").get(issueId) as { projectId: string; isDraft: number; closedAt: string | null } | null;
      // Never touch drafts (including the actor's own), archived projects or moved issues.
      if (!row || row.projectId !== mapping.projectId || row.isDraft || row.closedAt) return;
      const before = issueSnapshot(db, issueId), time = issueEventTime(db, [issueId]);
      db.query("UPDATE issues SET closedAt=?,closedById=?,closeReason='completed',duplicateOfId=NULL,updatedAt=? WHERE id=?").run(time, actor.id, time, issueId);
      recordIssueChange(db, issueId, actor.id, before, time);
      const comment = `Closed automatically after resolving ${change.noun} merged: ${change.url}`;
      db.query("INSERT INTO comments (id,issueId,authorId,body,createdAt,updatedAt) VALUES (?,?,?,?,?,?)").run(randomUUID(), issueId, actor.id, comment, time, time);
      recordHistory(db, issueId, actor.id, "commented", [{ field: "comment", before: null, after: comment }], time);
      c.putLink(issueId, { externalId: `${host.externalPrefix}:${change.id}`, title: change.title, url: change.url, status: "Merged", tone: "success" });
      c.set(`${host.updatedKey}:${issueId}:${change.id}`, change.updatedAt);
    },
  };
}
export type RepositoryStorage = ReturnType<typeof repositoryStorage>;
