import { createHash } from "node:crypto";
import { orderedLanes } from "../shared/board";
import type { BoardSettings, Comment, Issue } from "../shared/types";

export interface McpIssueSearch {
  state?: "open" | "closed" | "draft";
  text?: string;
  searchIn?: "title" | "all" | "comments";
  /** Stable lane value; null selects issues without a board card. */
  lane?: string | null;
  tag?: string;
  updatedSince?: string;
  creator?: string;
  limit?: number;
  cursor?: string;
}

export type SearchComment = Pick<Comment, "id" | "issueId" | "body">;
export type SearchMatch = { source: "title" | "body" } | { source: "comment"; commentId: string };

export interface McpIssueSearchRow {
  id: string;
  number: number;
  projectId: string | null;
  title: string;
  state: Issue["state"];
  boardLane: { value: string; label: string; hidden: boolean } | null;
  /** Upvotes minus downvotes. */
  rank: number;
  updatedAt: string;
  snippet: string;
  /** Source of the excerpt, or title when only the title matched; null without search words. */
  match: SearchMatch | null;
}

type Key = [allTitle: number, titleMatches: number, updated: number, id: string];
const cursorError = () => new Error("Invalid or mismatched search cursor. Restart the search without a cursor.");

/** Descending relevance, modification time and numeric internal ID. */
function compareKeys(a: Key, b: Key): number {
  for (const index of [0, 1, 2] as const) {
    if (a[index] !== b[index]) return b[index] - a[index];
  }
  const left = BigInt(a[3]);
  const right = BigInt(b[3]);
  return left === right ? 0 : left > right ? -1 : 1;
}

function decodeCursor(cursor: string, fingerprint: string, wordCount: number): Key {
  // Bound before decoding; require canonical base64url rather than Buffer's permissive decoder.
  if (cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw cursorError();
  try {
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor) throw cursorError();
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(value) || value.length !== 3 || value[0] !== 1 || value[1] !== fingerprint) throw cursorError();
    const key: unknown = value[2];
    if (!Array.isArray(key) || key.length !== 4
      || (key[0] !== 0 && key[0] !== 1)
      || !Number.isSafeInteger(key[1]) || key[1] < 0 || key[1] > wordCount
      || key[0] !== Number(key[1] === wordCount)
      || !Number.isSafeInteger(key[2]) || Math.abs(key[2]) > 8.64e15
      || typeof key[3] !== "string" || !/^[1-9][0-9]{0,15}$/.test(key[3])) throw cursorError();
    return key as Key;
  } catch {
    throw cursorError();
  }
}

export function snippet(body: string, words: string[]): string {
  const text = body.replace(/\s+/g, " ").trim();
  if (text.length <= 200) return text;
  const lower = text.toLowerCase();
  const first = words.reduce((found, word) => {
    const index = lower.indexOf(word);
    return index < 0 ? found : Math.min(found, index);
  }, Infinity);
  const start = Number.isFinite(first) ? Math.max(0, first - 60) : 0;
  const prefix = start > 0 ? "…" : "";
  // Reserve a character for the trailing ellipsis even when close to the end.
  const excerpt = text.slice(start, start + 199 - prefix.length);
  return prefix + excerpt + (start + excerpt.length < text.length ? "…" : "");
}

export function withoutTitle(body: string, title: string): string {
  const text = body.trim();
  const lines = text.split(/\r?\n/);
  const first = lines[0] ?? "";
  const heading = first.replace(/^#{1,6}[ \t]+/, "").replace(/[ \t]+#+[ \t]*$/, "").trim();
  if (heading !== title.trim()) return text;
  const setext = lines[1] !== undefined && /^[ \t]*(?:=+|-+)[ \t]*$/.test(lines[1]);
  return lines.slice(setext ? 2 : 1).join("\n").trim();
}

/** Search only already-authorized issues/comments. Scope must identify the caller/workspace/project. */
export function searchIssues(issues: Issue[], boards: Record<string, BoardSettings>, input: McpIssueSearch, scopeKey: string, comments: SearchComment[] = []): {
  issues: McpIssueSearchRow[];
  total: number;
  nextCursor: string | null;
} {
  const words = [...new Set((input.text ?? "").toLowerCase().split(/\s+/).filter(Boolean))].sort();
  const searchIn = input.searchIn ?? "all";
  const since = input.updatedSince === undefined ? null : Date.parse(input.updatedSince);
  if (since !== null && !Number.isFinite(since)) throw new Error("Invalid updatedSince timestamp.");
  const limit = typeof input.limit === "number" && Number.isFinite(input.limit)
    ? Math.max(1, Math.min(50, Math.floor(input.limit))) : 20;
  const fingerprint = createHash("sha256").update(JSON.stringify([
    scopeKey, input.state ?? null, words, searchIn,
    input.lane === undefined ? ["any"] : ["lane", input.lane],
    input.tag ?? null, since, input.creator ?? null,
  ])).digest("base64url");
  const after = input.cursor === undefined ? null : decodeCursor(input.cursor, fingerprint, words.length);
  const cards = new Map<string, Map<string, string>>();
  for (const [projectId, board] of Object.entries(boards)) {
    cards.set(projectId, new Map(board.cards.map((card) => [card.issueId, card.lane])));
  }
  const commentsByIssue = new Map<string, SearchComment[]>();
  if (searchIn !== "title") {
    const authorizedIds = new Set(issues.map((issue) => issue.id));
    for (const comment of comments) {
      if (!authorizedIds.has(comment.issueId)) continue;
      const list = commentsByIssue.get(comment.issueId) ?? [];
      list.push(comment);
      commentsByIssue.set(comment.issueId, list);
    }
  }
  const matches: { issue: Issue; key: Key; lane: string | null; excerpt: string; match: SearchMatch | null }[] = [];
  for (const issue of issues) {
    const lane = issue.projectId === null ? null : cards.get(issue.projectId)?.get(issue.id) ?? null;
    const updated = Date.parse(issue.updatedAt);
    if ((input.state !== undefined && issue.state !== input.state)
      || (input.lane !== undefined && lane !== input.lane)
      || (input.tag !== undefined && !issue.labels.includes(input.tag))
      || (input.creator !== undefined && issue.authorId !== input.creator)
      || (since !== null && !(updated >= since))) continue;
    const title = searchIn === "comments" ? "" : issue.title.toLowerCase();
    const body = withoutTitle(issue.body, issue.title);
    const sources: { text: string; match: SearchMatch }[] = searchIn === "all" ? [{ text: body, match: { source: "body" } }] : [];
    if (searchIn !== "title") for (const comment of commentsByIssue.get(issue.id) ?? []) {
      sources.push({ text: comment.body, match: { source: "comment", commentId: comment.id } });
    }
    const scored = sources.map((source) => ({ ...source, lower: source.text.toLowerCase(), count: 0 }));
    if (!words.every((word) => title.includes(word) || scored.some((source) => source.lower.includes(word)))) continue;
    for (const source of scored) source.count = words.filter((word) => source.lower.includes(word)).length;
    // Prefer the most informative excerpt, retaining body/chronological comment order on ties.
    scored.sort((a, b) => b.count - a.count);
    const best = scored[0];
    const titleMatches = words.filter((word) => title.includes(word)).length;
    const match: SearchMatch | null = words.length === 0 ? null : best && best.count > 0 ? best.match : { source: "title" };
    const excerpt = words.length === 0 ? (searchIn === "comments" ? "" : snippet(body, []))
      : best && best.count > 0 ? snippet(best.text, words) : "";
    matches.push({ issue, lane, excerpt, match, key: [Number(titleMatches === words.length), titleMatches, Number.isFinite(updated) ? updated : 0, issue.id] });
  }
  matches.sort((a, b) => compareKeys(a.key, b.key));
  const remaining = after ? matches.filter((match) => compareKeys(match.key, after) > 0) : matches;
  const page = remaining.slice(0, limit);
  return {
    issues: page.map(({ issue, lane, excerpt, match }) => {
      const board = issue.projectId === null ? undefined : boards[issue.projectId];
      const definition = board && lane !== null ? orderedLanes([lane], board.customLanes, board.laneLabels)[0] : undefined;
      return {
        id: issue.id, number: issue.number, projectId: issue.projectId,
        title: issue.title, state: issue.state, updatedAt: issue.updatedAt, rank: issue.rank,
        boardLane: board && definition ? { value: definition.value, label: definition.label, hidden: !board.lanes.includes(definition.value) } : null,
        snippet: excerpt,
        match,
      };
    }),
    total: matches.length,
    nextCursor: remaining.length > limit && page.length > 0
      ? Buffer.from(JSON.stringify([1, fingerprint, page[page.length - 1]!.key])).toString("base64url") : null,
  };
}
