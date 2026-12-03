import type { Database } from "bun:sqlite";
import type { IssueCloseReason, IssueSearchResult, User } from "../shared/types";
import { issueAccessParams, visibleIssueSql } from "./project-access";
import { snippet, withoutTitle } from "./mcp-search";

export const ISSUE_SEARCH_MAX_WORDS = 10;
export const ISSUE_SEARCH_MAX_LIMIT = 50;

type Row = {
  id: number | string; number: number; title: string; body: string; closedAt: string | null;
  closeReason: IssueCloseReason | null; isDraft: number; projectId: string | null; updatedAt: string;
};
const columns = "i.id,i.number,i.title,i.body,i.closedAt,i.closeReason,i.isDraft,i.projectId,i.updatedAt";

/** Readable excerpt text: drops comments and images, keeps link text and strips markers. */
function plain(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, " ")
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+)/gm, "")
    .replace(/(\*\*|__|`+|~~)/g, "")
    .replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,}|`{3,}.*)[ \t]*$/gm, " ");
}

const count = (text: string, words: string[]) => words.filter((word) => text.includes(word)).length;

/**
 * Workspace-wide issue search for the browser's global search. Every word has
 * to appear in the title, the body or one comment of the issue (case-insensitive
 * substring, like issue references). Results use the issue list's authorization:
 * the caller's workspace, readable projects and own drafts only. An exact issue
 * number (`12` or `!12`) comes first; then issues whose title holds more of the
 * words, then the most recently updated. Without words, the most recently
 * updated issues.
 */
export function searchWorkspaceIssues(db: Database, user: User, query: string, limit: number): { issues: IssueSearchResult[]; hasMore: boolean } {
  const words = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, ISSUE_SEARCH_MAX_WORDS);
  const access = issueAccessParams(user);
  const result = (row: Row, match: IssueSearchResult["match"], excerpt: string): IssueSearchResult => ({
    id: String(row.id), number: row.number, title: row.title,
    state: row.isDraft ? "draft" : row.closedAt ? "closed" : "open",
    closeReason: row.closedAt ? row.closeReason ?? "completed" : null,
    projectId: row.projectId, updatedAt: row.updatedAt, match, snippet: excerpt,
  });
  if (!words.length) {
    const rows = db.query(`SELECT ${columns} FROM issues i WHERE ${visibleIssueSql} ORDER BY i.updatedAt DESC,i.id DESC LIMIT ?`)
      .all(...access, limit + 1) as Row[];
    return { issues: rows.slice(0, limit).map((row) => result(row, null, snippet(plain(withoutTitle(row.body, row.title)), []))), hasMore: rows.length > limit };
  }
  const number = /^!?([1-9][0-9]{0,15})$/.exec(query.trim())?.[1];
  const exact = number ? db.query(`SELECT ${columns} FROM issues i WHERE i.number=? AND ${visibleIssueSql}`)
    .get(Number(number), ...access) as Row | null : null;
  const titleScore = words.map(() => "(instr(lower(i.title),?)>0)").join("+");
  const everyWord = words.map(() => `(instr(lower(i.title),?)>0 OR instr(lower(i.body),?)>0
    OR EXISTS(SELECT 1 FROM comments c WHERE c.issueId=i.id AND instr(lower(c.body),?)>0))`).join(" AND ");
  const rows = db.query(`SELECT ${columns},${titleScore} AS titleScore FROM issues i
    WHERE ${visibleIssueSql} AND ${everyWord}${exact ? " AND i.id<>?" : ""}
    ORDER BY titleScore DESC,i.updatedAt DESC,i.id DESC LIMIT ?`)
    .all(...words, ...access, ...words.flatMap((word) => [word, word, word]), ...(exact ? [exact.id] : []), limit + 1) as Row[];
  const comments = db.query(`SELECT id,body FROM comments c WHERE c.issueId=? AND (${words.map(() => "instr(lower(c.body),?)>0").join(" OR ")})
    ORDER BY c.createdAt,c.id LIMIT 50`);
  const found = rows.map((row) => {
    const body = plain(withoutTitle(row.body, row.title));
    const title = row.title.toLowerCase();
    if (count(title, words) === words.length) {
      const inBody = count(body.toLowerCase(), words) > 0;
      return result(row, { source: "title" }, snippet(body, inBody ? words : []));
    }
    // The best excerpt holds the most words; the body wins ties over comments.
    let best = { count: count(body.toLowerCase(), words), match: { source: "body" } as IssueSearchResult["match"], text: body };
    for (const comment of comments.all(String(row.id), ...words) as { id: string; body: string }[]) {
      const text = plain(comment.body);
      const hits = count(text.toLowerCase(), words);
      if (hits > best.count) best = { count: hits, match: { source: "comment", commentId: comment.id }, text };
    }
    // Words found only in markup that excerpts leave out, such as a link's URL.
    return best.count ? result(row, best.match, snippet(best.text, words)) : result(row, { source: "body" }, snippet(body, []));
  });
  const issues = exact ? [result(exact, { source: "number" }, snippet(plain(withoutTitle(exact.body, exact.title)), [])), ...found] : found;
  return { issues: issues.slice(0, limit), hasMore: issues.length > limit };
}
