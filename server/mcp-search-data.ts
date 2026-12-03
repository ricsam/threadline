import type { Database } from "bun:sqlite";
import { HTTPException } from "hono/http-exception";
import type { User } from "../shared/types";
import type { SearchComment } from "./mcp-search";
import { issueAccessParams, visibleIssueSql } from "./project-access";

export const MAX_SEARCH_COMMENTS = 100_000;
export const MAX_SEARCH_COMMENT_CHARS = 20_000_000;

/** One batch query, with the same workspace, draft and per-project authorization as issue lists.
 * undefined selects all visible projects; null selects unlinked issues only.
 */
export function listSearchComments(db: Database, user: User, projectId?: string | null): SearchComment[] {
  const rows = db.query(`SELECT CAST(c.id AS TEXT) AS id,CAST(c.issueId AS TEXT) AS issueId,
      CASE WHEN length(c.body)>${MAX_SEARCH_COMMENT_CHARS} THEN '' ELSE c.body END AS body,
      length(c.body) AS bodyLength
    FROM comments c JOIN issues i ON i.id=c.issueId
    WHERE ${visibleIssueSql}${projectId === undefined ? "" : " AND i.projectId IS ?"}
    ORDER BY c.createdAt,c.id LIMIT ${MAX_SEARCH_COMMENTS + 1}`);
  const comments: SearchComment[] = [];
  let chars = 0;
  // Iterate rather than all(): reject overflow before materializing an unbounded corpus.
  for (const row of rows.iterate(...issueAccessParams(user), ...(projectId === undefined ? [] : [projectId])) as Iterable<SearchComment & { bodyLength: number }>) {
    chars += Math.max(row.bodyLength, row.body.length);
    if (comments.length >= MAX_SEARCH_COMMENTS || chars > MAX_SEARCH_COMMENT_CHARS)
      throw new HTTPException(413, { message: "Too many comments to search. Narrow the search to a project or use title search." });
    comments.push({ id: row.id, issueId: row.issueId, body: row.body });
  }
  return comments;
}
