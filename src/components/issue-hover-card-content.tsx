import { useEffect, useState, type ReactNode } from "react";
import { CalendarClock, Columns3, Folder, GitBranch, Link2, MessageSquare } from "lucide-react";
import { LANES, type BoardSettings, type Issue, type IssueDetail, type IssueRelationship } from "../../shared/types";
import type { IssueDependencies } from "../../shared/issue-dependencies";
import type { IssueBacklinks } from "../../shared/issue-backlinks";
import type { ExternalLink } from "../../shared/plugins";
import type { IssueBadge } from "../../shared/annotations";
import { api, getApiWorkspace, message } from "../lib/api";
import { closeReasonLabels } from "../lib/issue-close-reasons";
import { effectiveDeadlineAt } from "../lib/deadline-time";
import { issuePath, useWorkspace } from "../lib/workspace";
import { httpUrl } from "../plugins/r5d";
import { isPullRequestLink, pullRequests } from "../lib/pull-request-links";
import { DeadlineBadge } from "./deadline-badge";
import { IssueStateBadge } from "./lifecycle";
import { Markdown } from "./markdown";
import { PullRequestLinks } from "./pull-request-links";
import { AnnotationBadges } from "./issue-annotations";
import { Avatar } from "./ui/avatar";
import "./plugins.css";

type Lane = { label: string; hidden: boolean } | null;
/** Each section is undefined while loading and "error" when it could not load. */
interface Preview {
  detail: IssueDetail;
  dependencies?: IssueDependencies | "error";
  backlinks?: IssueBacklinks | "error";
  lane?: Lane | "error";
}
type Row = IssueRelationship & { duplicate?: boolean };

// Recently shown previews appear at once when hovered again, then refresh.
const recent = new Map<string, Preview>();
function remember(key: string, preview: Preview) {
  recent.delete(key);
  recent.set(key, preview);
  if (recent.size > 30) recent.delete(recent.keys().next().value!);
}

function boardLane(board: BoardSettings, issueId: string): Lane {
  const card = board.cards.find(item => item.issueId === issueId);
  if (!card) return null;
  const label = board.laneLabels?.[card.lane] || [...LANES, ...board.customLanes].find(lane => lane.value === card.lane)?.label || card.lane;
  return { label, hidden: !board.lanes.includes(card.lane) };
}

/** The same reads as the issue sidebar, through the same permission-checked endpoints. */
function useHoverPreview(number: string) {
  const { projects } = useWorkspace();
  const key = `${getApiWorkspace()}:${number}`;
  const [state, setState] = useState(() => ({ preview: recent.get(key) ?? null, error: "" }));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let preview: Preview | null = null;
    const update = (patch: Partial<Preview>) => {
      if (signal.aborted || !preview) return;
      preview = { ...preview, ...patch };
      remember(key, preview);
      setState({ preview, error: "" });
    };
    // An aborted read can resolve without a body, so failures and malformed results both mark the section.
    const section = <T,>(path: string, loaded: (result: T) => Partial<Preview>, failed: Partial<Preview>) =>
      api<T>(path, { signal }).then(result => update(loaded(result))).catch(() => update(failed));
    api<IssueDetail>(`/api/issues/by-number/${number}`, { signal }).then((detail) => {
      if (signal.aborted) return;
      const { issue } = detail;
      const previous = recent.get(key);
      preview = previous?.detail.issue.id === issue.id ? previous : { detail };
      update({ detail });
      // Drafts have no relationships and cannot be on a board.
      if (issue.state === "draft") return;
      void section<IssueDependencies>(`/api/issues/${issue.id}/dependencies`, dependencies => ({ dependencies: { dependencies: dependencies.dependencies, dependents: dependencies.dependents } }), { dependencies: "error" });
      void section<IssueBacklinks>(`/api/issues/${issue.id}/backlinks`, backlinks => ({ backlinks: { references: backlinks.references } }), { backlinks: "error" });
      const project = projects.find(item => item.id === issue.projectId);
      if (project) void section<{ board: BoardSettings }>(`/api/projects/${encodeURIComponent(project.slug)}/board`, ({ board }) => ({ lane: boardLane(board, issue.id) }), { lane: "error" });
    }).catch((cause) => {
      if (!signal.aborted) setState({ preview: null, error: message(cause) });
    });
    return () => controller.abort();
  }, [key]);
  return state;
}

function DuplicateTarget({ id, workspaceSlug }: { id: string; workspaceSlug: string }) {
  const [target, setTarget] = useState<Issue | null | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    api<IssueDetail>(`/api/issues/${id}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setTarget(result.issue); })
      .catch(() => { if (!controller.signal.aborted) setTarget(null); });
    return () => controller.abort();
  }, [id]);
  if (target === undefined) return <span>…</span>;
  return target ? <a href={issuePath({ workspaceSlug, number: target.number })}>!{target.number}</a> : <span>an unavailable issue</span>;
}

/** Plugin badges without their menus or polling; each still links to its source.
 * The badges tools attach follow as pills, all of them. */
function StaticExternalLinks({ links, badges }: { links: ExternalLink[]; badges: IssueBadge[] }) {
  const safe = links.filter(link => httpUrl(link.url));
  if (!safe.length && !badges.length) return null;
  return <div className="external-links issue-hover-card-links" aria-label="External links">
    {safe.filter(link => !isPullRequestLink(link)).map(link => <a key={`${link.pluginId}:${link.externalId}`} href={httpUrl(link.url)!} target="_blank" rel="noopener noreferrer"
      className={`external-link tone-${["neutral", "info", "success", "warning", "danger"].includes(link.tone) ? link.tone : "neutral"}`}
      title={`${link.title}${link.status ? ` · ${link.status}` : ""}`}>
      {link.pluginId === "r5d" && <GitBranch size={12} aria-hidden="true" />}{link.title}{link.status && <span> · {link.status}</span>}
    </a>)}
    <PullRequestLinks pulls={pullRequests(safe)} compact={false} menus={false} />
    {badges.length > 0 && <div className="external-links external-links-compact issue-hover-card-badges"><AnnotationBadges badges={badges} compact menus={false} /></div>}
  </div>;
}

function RelationshipSection({ title, icon, rows, workspaceSlug, children }: {
  title: string;
  icon?: ReactNode;
  rows: Row[];
  workspaceSlug: string;
  children?: ReactNode;
}) {
  if (!rows.length) return null;
  return <section className="issue-hover-card-section" aria-label={title}>
    <h3>{icon}{title} <span className="count">{rows.length}</span></h3>
    {children}
    <ul className="issue-hover-card-rows">
      {rows.map(row => <li key={row.id}>
        <IssueStateBadge state={row.state} closeReason={row.duplicate ? "duplicate" : undefined} variant="icon" />
        <div>
          <a href={issuePath({ workspaceSlug, number: row.number })}><span className="muted">!{row.number}</span> {row.title}</a>
          {row.duplicate && <small className="muted">Closed as a duplicate of this issue</small>}
        </div>
      </li>)}
    </ul>
  </section>;
}

/** Everything the issue sidebar shows, read-only: no editor, pickers, selection or other actions. */
export function IssueHoverCardContent({ number }: { number: string }) {
  const { users, projects } = useWorkspace();
  const { preview, error } = useHoverPreview(number);
  if (!preview) return error
    ? <p className="issue-hover-card-error" role="alert">Could not load issue !{number}: {error}</p>
    : <p className="issue-hover-card-status muted" role="status">Loading issue !{number}…</p>;
  const { issue, comments } = preview.detail;
  const project = projects.find(item => item.id === issue.projectId);
  const projectName = issue.projectId === null ? "No project" : project ? `${project.name}${project.archivedAt ? " (archived)" : ""}` : "Unavailable project";
  const published = issue.state !== "draft";
  const lane = preview.lane;
  const laneName = lane && lane !== "error" ? `${lane.label}${lane.hidden ? " (hidden)" : ""}` : "Not on project board";
  const deadlineAt = effectiveDeadlineAt(issue);
  const closer = users.find(user => user.id === issue.closedById)?.name;
  const { dependencies, backlinks } = preview;
  const blockers = dependencies && dependencies !== "error" ? dependencies.dependencies : [];
  const closedBlockers = blockers.filter(row => row.state === "closed").length;
  return <>
    <header className="issue-hover-card-header">
      <a className="issue-hover-card-permalink" href={issuePath(issue)} data-issue-hover-card-primary="" aria-label={`Issue !${issue.number}`}>!{issue.number}</a>
      <IssueStateBadge state={issue.state} closeReason={issue.closeReason} />
      {published && <span className="issue-hover-card-chip" title="Rank: upvotes minus downvotes">
        <span>Rank {issue.rank.toLocaleString()}</span>
      </span>}
      <span className="issue-hover-card-chip" title={`Project: ${projectName}`}>
        <Folder size={12} aria-hidden="true" /><span className="sr-only">Project: </span><span>{projectName}</span>
      </span>
      {published && project && lane !== undefined && lane !== "error" && <span className="issue-hover-card-chip" title={`Project board lane: ${laneName}`}>
        <Columns3 size={12} aria-hidden="true" /><span className="sr-only">Project board lane: </span><span>{laneName}</span>
      </span>}
    </header>
    {deadlineAt && <div className="issue-hover-card-deadline">
      <CalendarClock size={14} aria-hidden="true" /><span>Deadline</span><DeadlineBadge at={deadlineAt} mode="relative" />
      {issue.deadline?.inherited && <small className="muted">{issue.deadline.source ? `Inherited from !${issue.deadline.source.number}` : "Inherited from an unavailable issue"}</small>}
    </div>}
    <StaticExternalLinks links={issue.externalLinks ?? []} badges={issue.badges ?? []} />
    <p className="issue-hover-card-meta muted">
      Created <time dateTime={issue.createdAt}>{new Date(issue.createdAt).toLocaleDateString()}</time>
      {" · by "}{users.find(user => user.id === issue.authorId)?.name || "a teammate"}
      {issue.closedAt && <> · Closed as {closeReasonLabels[issue.closeReason ?? "completed"].toLowerCase()} {new Date(issue.closedAt).toLocaleDateString()}{closer && ` by ${closer}`}
        {issue.duplicateOfId && <> · Duplicate of <DuplicateTarget id={issue.duplicateOfId} workspaceSlug={issue.workspaceSlug} /></>}
      </>}
    </p>
    <article className="issue-hover-card-body" aria-label="Issue"><Markdown mentionUsers={users}>{issue.body}</Markdown></article>
    {published && <>
      <RelationshipSection title="Depends on" icon={<GitBranch size={14} aria-hidden="true" />} rows={blockers} workspaceSlug={issue.workspaceSlug}>
        <p className="issue-hover-card-progress muted">{closedBlockers} of {blockers.length} closed</p>
      </RelationshipSection>
      <RelationshipSection title="Blocks" rows={dependencies && dependencies !== "error" ? dependencies.dependents : []} workspaceSlug={issue.workspaceSlug} />
      <RelationshipSection title="Referenced in" icon={<Link2 size={14} aria-hidden="true" />} rows={backlinks && backlinks !== "error" ? backlinks.references : []} workspaceSlug={issue.workspaceSlug} />
      {(dependencies === undefined || backlinks === undefined) && <p className="issue-hover-card-note muted" role="status">Loading dependencies and references…</p>}
      {dependencies === "error" && <p className="issue-hover-card-note issue-hover-card-error">Could not load dependencies.</p>}
      {backlinks === "error" && <p className="issue-hover-card-note issue-hover-card-error">Could not load references.</p>}
    </>}
    {comments.length > 0 && <section className="issue-hover-card-section" aria-label="Discussion">
      <h3><MessageSquare size={14} aria-hidden="true" />Discussion <span className="count">{comments.length}</span></h3>
      {comments.map((comment) => {
        const author = users.find(user => user.id === comment.authorId);
        return <article key={comment.id} className="issue-hover-card-comment">
          <Avatar name={author?.name} id={author?.id ?? null} size="small" />
          <div>
            <header><strong>{author?.name || "Teammate"}</strong><time dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString()}</time></header>
            <Markdown mentionUsers={users}>{comment.body}</Markdown>
          </div>
        </article>;
      })}
    </section>}
  </>;
}
