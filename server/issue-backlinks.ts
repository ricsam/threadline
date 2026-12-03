import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import type { IssueBacklinks } from "../shared/issue-backlinks";
import type { Issue, User } from "../shared/types";
import { issueAccessParams, visibleIssueSql, workspaceIdFor, projectAccess } from "./project-access";
import { markdownReferences } from "./markdown-references";

export const BACKLINK_LIMITS = { issues: 10000, comments: 100000, characters: 20_000_000 } as const;
type Row = { id: string; number: number; title: string; closedAt: string | null; closeReason: string | null; duplicateOfId: string | null; body: string; projectId: string | null; authorId: string; archivedAt: string | null };
function tooLarge(message: string): never { throw new HTTPException(413, { message }); }

export function backlinkService(db: Database, baseUrl: string) {
  const access = projectAccess(db);
  // Only parsing is cached (shared with dependencies, deadlines and GitHub
  // linking). Each request rechecks visibility and current content.
  const numbers = (body: string, workspaceSlug: string) => markdownReferences(body, { baseUrl, workspaceSlug }).backlinks;
  // The route authorizes the target before calling this service.
  function incoming(target: Pick<Issue, "id" | "number">, user: User): IssueBacklinks {
    const rows = db.query(`SELECT CAST(i.id AS TEXT) AS id,i.number,i.title,i.closedAt,i.closeReason,
      CAST(i.duplicateOfId AS TEXT) AS duplicateOfId,i.body,i.projectId,i.authorId,p.archivedAt
      FROM issues i LEFT JOIN projects p ON p.id=i.projectId
      WHERE i.isDraft=0 AND i.id!=? AND ${visibleIssueSql} ORDER BY i.number LIMIT ?`)
      .all(target.id, ...issueAccessParams(user), BACKLINK_LIMITS.issues + 1) as Row[];
    if (rows.length > BACKLINK_LIMITS.issues) tooLarge(`Backlinks exceed ${BACKLINK_LIMITS.issues} visible source issues`);
    const workspaceSlug = (db.query("SELECT slug FROM workspaces WHERE id=?").get(workspaceIdFor(user)) as { slug: string }).slug;
    const referenced = new Set<string>();
    let characters = 0;
    const parse = (id: string, body: string) => {
      characters += body.length;
      if (characters > BACKLINK_LIMITS.characters) tooLarge(`Backlink sources exceed ${BACKLINK_LIMITS.characters} characters`);
      if (numbers(body, workspaceSlug).includes(target.number)) referenced.add(id);
    };
    for (const row of rows) parse(row.id, row.body);
    const comments = db.query(`SELECT CAST(c.issueId AS TEXT) AS issueId,c.body FROM comments c JOIN issues i ON i.id=c.issueId
      WHERE i.isDraft=0 AND i.id!=? AND ${visibleIssueSql} ORDER BY c.id LIMIT ?`)
      .all(target.id, ...issueAccessParams(user), BACKLINK_LIMITS.comments + 1) as { issueId: string; body: string }[];
    if (comments.length > BACKLINK_LIMITS.comments) tooLarge(`Backlinks exceed ${BACKLINK_LIMITS.comments} comments`);
    for (const comment of comments) parse(comment.issueId, comment.body);
    return { references: rows.flatMap((row) => {
      const duplicate = !!row.closedAt && row.closeReason === "duplicate" && row.duplicateOfId === target.id;
      return duplicate || referenced.has(row.id) ? [{
        id: row.id, number: row.number, title: row.title,
        state: row.closedAt ? "closed" as const : "open" as const, duplicate,
        projectId: row.projectId, access: !row.archivedAt && access.canWriteIssue(row, user) ? "full" as const : "read" as const,
      }] : [];
    }) };
  }
  return { incoming };
}
