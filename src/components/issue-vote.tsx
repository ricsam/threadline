import { memo, useEffect, useState, type MouseEvent } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { Issue } from "../../shared/types";
import { useWorkspace } from "../lib/workspace";
import { useIssueRankUpdates, usePendingVotes, voteOnIssue } from "../lib/issue-votes";
import { useNotification } from "./ui/snackbar";
import { Tooltip } from "./ui/tooltip";
import "./issue-vote.css";

type VoteIssue = Pick<Issue, "id" | "number" | "workspaceSlug" | "rank" | "state" | "access" | "projectId">;

/** Why the signed-in person cannot vote on an issue, or null when they can.
 * Voting needs the same rights as editing the published issue. */
export function voteBlocker(issue: Pick<Issue, "state" | "access">, archived: boolean): string | null {
  if (issue.state === "draft") return "Publish this draft before voting on it";
  if (archived) return "Restore the project to vote on its issues";
  if (issue.access !== "full") return "Only people who can edit this issue can vote on it";
  return null;
}

/**
 * The issue's rank between upvote and downvote buttons, like Reddit or Stack
 * Overflow. People may vote as often as they like: each click counts at once
 * and quick clicks are sent together (see lib/issue-votes).
 */
export const IssueVote = memo(function IssueVote({ issue, className = "", archived: archivedProp }: { issue: VoteIssue; className?: string; archived?: boolean }) {
  const { projects } = useWorkspace();
  const notify = useNotification();
  const pending = usePendingVotes(issue.id);
  // Where the caller's copy of the issue does not follow votes, show the
  // server's answer until that copy changes.
  const [confirmed, setConfirmed] = useState<{ from: number; rank: number } | null>(null);
  useIssueRankUpdates((issueId, rank) => { if (issueId === issue.id) setConfirmed({ from: issue.rank, rank }); });
  useEffect(() => { setConfirmed((current) => current && current.from !== issue.rank ? null : current); }, [issue.rank]);
  const rank = (confirmed?.from === issue.rank ? confirmed.rank : issue.rank) + pending;
  const archived = archivedProp ?? (!!issue.projectId && !!projects.find((project) => project.id === issue.projectId)?.archivedAt);
  const blocker = voteBlocker(issue, archived);
  function vote(event: MouseEvent<HTMLButtonElement>, direction: 1 | -1) {
    // Cards and rows open issues on click; a vote never does.
    event.preventDefault();
    event.stopPropagation();
    if (blocker) return;
    voteOnIssue(issue, direction, (error) => notify(error, "error"));
  }
  const button = (direction: 1 | -1) => {
    const label = direction === 1 ? "Upvote" : "Downvote";
    return <Tooltip content={blocker ?? label}>
      <button type="button" className={`issue-vote-button issue-vote-${direction === 1 ? "up" : "down"}`}
        aria-label={`${label} !${issue.number}`} aria-disabled={blocker ? true : undefined}
        onClick={(event) => vote(event, direction)}>
        {direction === 1 ? <ArrowUp size={12} strokeWidth={2.1} aria-hidden="true" /> : <ArrowDown size={12} strokeWidth={2.1} aria-hidden="true" />}
      </button>
    </Tooltip>;
  };
  return <div className={`issue-vote ${className}`} role="group" aria-label={`Rank of !${issue.number}`}
    data-pending={pending ? "" : undefined} data-rank={rank > 0 ? "positive" : rank < 0 ? "negative" : "zero"}>
    {button(1)}
    <span className="issue-vote-rank" aria-live="polite" aria-atomic="true"><span className="sr-only">Rank </span>{rank.toLocaleString()}</span>
    {button(-1)}
  </div>;
});
