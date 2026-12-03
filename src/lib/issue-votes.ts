import { useEffect, useRef, useState } from "react";
import type { Issue } from "../../shared/types";
import { MAX_VOTE_DELTA } from "../../shared/issue-rank";
import { api, message } from "./api";

/** Quick repeated votes on an issue are sent together once the clicking pauses,
 * so a list sorted by rank reorders once instead of after every click. */
export const VOTE_BATCH_DELAY_MS = 500;

type VoteTarget = Pick<Issue, "id" | "number" | "workspaceSlug">;
interface PendingVotes {
  target: VoteTarget;
  /** Clicked but not sent yet, and sent but not answered yet. */
  unsent: number;
  sending: number;
  timer: ReturnType<typeof setTimeout> | null;
  onError: (error: string) => void;
}
type RankListener = (issueId: string, rank: number) => void;

/** One queue per issue for the whole app: every place that shows an issue shows
 * the same optimistic rank, and votes are still sent after their button unmounts. */
const pending = new Map<string, PendingVotes>();
const changeListeners = new Set<() => void>();
const rankListeners = new Set<RankListener>();
const changed = () => { for (const listener of [...changeListeners]) listener(); };

async function send(issueId: string, keepalive = false) {
  const entry = pending.get(issueId);
  if (!entry || entry.sending) return;
  if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
  // Votes that cancel out, such as an upvote and then a downvote, need no request.
  if (!entry.unsent) { pending.delete(issueId); changed(); return; }
  const delta = Math.max(-MAX_VOTE_DELTA, Math.min(MAX_VOTE_DELTA, entry.unsent));
  entry.unsent -= delta;
  entry.sending = delta;
  changed();
  try {
    const { issue } = await api<{ issue: Issue }>(`/api/issues/${encodeURIComponent(issueId)}/vote`, {
      method: "POST",
      // The vote belongs to the issue's workspace, even after switching to another one.
      headers: { "X-Workspace-Slug": entry.target.workspaceSlug },
      body: JSON.stringify({ delta }),
      keepalive,
    });
    entry.sending = 0;
    // Collections apply the server's rank in the same update as the cleared
    // pending count, so the shown number never jumps back for a moment.
    for (const listener of [...rankListeners]) listener(issue.id, issue.rank);
  } catch (cause) {
    entry.sending = 0;
    entry.unsent = 0;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    entry.onError(`Could not record your vote on !${entry.target.number}: ${message(cause)}`);
  }
  // Votes made while this request was in flight follow once the clicking pauses.
  if (entry.unsent && !entry.timer) void send(issueId);
  else if (!entry.unsent && !entry.timer) pending.delete(issueId);
  changed();
}

/** Add one up- (+1) or downvote (-1) to an issue. */
export function voteOnIssue(issue: VoteTarget, direction: 1 | -1, onError: (error: string) => void) {
  const entry = pending.get(issue.id) ?? { target: issue, unsent: 0, sending: 0, timer: null, onError };
  pending.set(issue.id, entry);
  entry.onError = onError;
  entry.unsent += direction;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  if (Math.abs(entry.unsent) >= MAX_VOTE_DELTA) void send(issue.id);
  else entry.timer = setTimeout(() => { entry.timer = null; void send(issue.id); }, VOTE_BATCH_DELAY_MS);
  changed();
}

/** Votes not yet confirmed by the server; the shown rank includes them. */
export function pendingVotes(issueId: string) {
  const entry = pending.get(issueId);
  return entry ? entry.unsent + entry.sending : 0;
}

/** This issue's pending votes, updated as they change. A plain state update, so
 * it is batched with the collections' rank updates (see send). Components of
 * other issues do not re-render. */
export function usePendingVotes(issueId: string) {
  const [count, setCount] = useState(() => pendingVotes(issueId));
  useEffect(() => {
    const listener = () => setCount(pendingVotes(issueId));
    listener();
    changeListeners.add(listener);
    return () => { changeListeners.delete(listener); };
  }, [issueId]);
  return count;
}

/** Hear every vote's resulting rank, to keep loaded copies of an issue current. */
export function useIssueRankUpdates(listener: RankListener) {
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => {
    const handle: RankListener = (issueId, rank) => latest.current(issueId, rank);
    rankListeners.add(handle);
    return () => { rankListeners.delete(handle); };
  }, []);
}

/** The same list with one issue's rank replaced, or the list itself when unchanged. */
export function withIssueRank<T extends Pick<Issue, "id" | "rank">>(issues: T[], issueId: string, rank: number): T[] {
  return issues.some((issue) => issue.id === issueId && issue.rank !== rank)
    ? issues.map((issue) => issue.id === issueId ? { ...issue, rank } : issue) : issues;
}

// Leaving the page sends votes still waiting for the clicking to pause.
if (typeof window !== "undefined") window.addEventListener("pagehide", () => {
  for (const issueId of [...pending.keys()]) void send(issueId, true);
});
