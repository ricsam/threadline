import { useId } from "react";
import { ChevronDown, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, type LucideIcon } from "lucide-react";
import { httpUrl } from "../plugins/r5d";
import {
  INLINE_PULL_REQUEST_LIMIT, describePullRequest, pullRequestGroups, pullRequestNouns, pullRequestSummary,
  type PullRequest, type PullRequestState,
} from "../lib/pull-request-links";
import { DropdownMenu, DropdownMenuContent } from "./ui/dropdown-menu";

const ICONS: Record<PullRequestState, LucideIcon> = {
  open: GitPullRequest, draft: GitPullRequestDraft, merged: GitMerge, closed: GitPullRequestClosed, other: GitPullRequest,
};
const toneClass = (tone: string) => `tone-${["neutral", "info", "success", "warning", "danger"].includes(tone) ? tone : "neutral"}`;

/** One pull request: its state icon and number, with its title where there is room. */
export function PullRequestLink({ pull, compact }: { pull: PullRequest; compact: boolean }) {
  const Icon = ICONS[pull.state];
  return <a className={`external-link pull-request-link ${toneClass(pull.link.tone)}`} href={httpUrl(pull.link.url)!}
    target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} title={describePullRequest(pull)}>
    <Icon size={compact ? 12 : 13} strokeWidth={1.85} aria-hidden="true" />
    <span className="pull-request-label">{pull.label}</span>
    {!compact && pull.title && <span className="pull-request-title">{pull.title}</span>}
    {!compact && pull.status && <span className="pull-request-status-label" aria-hidden="true">{pull.status}</span>}
    <span className="sr-only">{` (${pull.status.toLowerCase()} ${pull.noun})`}</span>
  </a>;
}

/** Many pull requests as one badge, like the r5d sessions badge: the count opens a menu of them by repository. */
export function PullRequestMenu({ pulls, compact }: { pulls: PullRequest[]; compact: boolean }) {
  const id = useId();
  const summary = pullRequestSummary(pulls);
  const { lead } = summary;
  const Icon = ICONS[lead.state];
  const count = `${pulls.length} ${pullRequestNouns(pulls, compact)}`;
  const heading = pullRequestNouns(pulls).replace(/^./, (letter) => letter.toUpperCase());
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button type="button" className={`external-link pull-request-group ${toneClass(lead.tone)}`} title={summary.text}
        aria-label={`${count}: ${summary.text}`} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
        <Icon size={12} aria-hidden="true" />
        <span>{count}{lead.count < pulls.length && ` · ${lead.count} ${lead.status.toLowerCase()}`}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenuContent className="pull-request-menu" align="start" aria-label={heading}
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onEscapeKeyDown={event => event.stopPropagation()}>
      <DropdownMenu.Label className="dropdown-menu-label">{heading} · {pulls.length}</DropdownMenu.Label>
      {pullRequestGroups(pulls).map((group, index) => <DropdownMenu.Group key={group.key} aria-labelledby={`${id}-${index}`}>
        <DropdownMenu.Label id={`${id}-${index}`} className="dropdown-menu-label pull-request-menu-source">{group.source}</DropdownMenu.Label>
        {group.pulls.map(pull => {
          const ItemIcon = ICONS[pull.state];
          return <DropdownMenu.Item key={`${pull.link.pluginId}:${pull.link.externalId}`} asChild className="dropdown-menu-item pull-request-menu-item">
            <a href={httpUrl(pull.link.url)!} target="_blank" rel="noopener noreferrer" title={describePullRequest(pull)}>
              <ItemIcon size={14} aria-hidden="true" />
              <span className="pull-request-menu-title">
                <span className="pull-request-label">{pull.number === null ? "PR" : `${pull.marker}${pull.number}`}</span>
                {pull.title && <> {pull.title}</>}
              </span>
              <span className={`pull-request-menu-status ${toneClass(pull.link.tone)}`}>{pull.status}</span>
            </a>
          </DropdownMenu.Item>;
        })}
      </DropdownMenu.Group>)}
    </DropdownMenuContent>
  </DropdownMenu.Root>;
}

/**
 * An issue's pull requests: up to three as their own badges, more as one menu
 * badge. Without menus (read-only previews) many are listed as compact badges.
 */
export function PullRequestLinks({ pulls, compact, menus = true }: { pulls: PullRequest[]; compact: boolean; menus?: boolean }) {
  if (!pulls.length) return null;
  const many = pulls.length > INLINE_PULL_REQUEST_LIMIT;
  if (many && menus) return <PullRequestMenu pulls={pulls} compact={compact} />;
  return <>{pulls.map(pull => <PullRequestLink key={`${pull.link.pluginId}:${pull.link.externalId}`} pull={pull} compact={compact || many} />)}</>;
}
