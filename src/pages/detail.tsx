import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  CircleCheck,
  MessageSquare,
  Pencil,
  RotateCcw,
  Save,
} from "lucide-react";
import type {
  Issue,
  IssueDetail,
  IssueState,
  IssueCloseReason,
  Comment,
  BoardSettings,
  DeletedIssue,
} from "../../shared/types";
import { canCreateIssues } from "../../shared/access";
import { bodyAfterLeadingTitle } from "../../shared/issue-content";
import { api, message } from "../lib/api";
import { useWorkspace, issuePath, projectPath, workspacePath, useWorkspaceDraftGuard, canCreateInWorkspace } from "../lib/workspace";
import { useNotifications } from "../lib/notifications";
import { Button, ErrorNotice, Loading } from "../components/ui/primitives";
import { Avatar } from "../components/ui/avatar";
import { useNotification } from "../components/ui/snackbar";
import { IssuePlacementControls } from "../components/issue-placement-controls";
import { ExternalLinks, PluginIssueActions } from "../components/plugin-issue";
import { AnnotationButtons, AnnotationLinks, AnnotationMetadata, useIssueAnnotations } from "../components/issue-annotations";
import { ShareIssue } from "../components/share-issue";
import { CopyIssueBody } from "../components/copy-issue-body";
import { IssueHistory } from "../components/issue-history";
import { IssueDeadlineControl } from "../components/issue-deadline";
import { IssueDependenciesSection } from "../components/issue-dependencies";
import { IssueBacklinksSection } from "../components/issue-backlinks";
import { RichEditor } from "../components/rich-editor";
import { Markdown } from "../components/markdown";
import { IssueStateBadge } from "../components/lifecycle";
import { CloseIssueButton } from "../components/close-issue-button";
import { IssueActionsMenu } from "../components/issue-actions-menu";
import { IssueVote } from "../components/issue-vote";
import { useIssueRankUpdates } from "../lib/issue-votes";
import { CommentItem } from "./comment";
import { CreateIssueDialog } from "../components/create-issue-dialog";
import { SAVE_ISSUE_KEYS, saveIssueTooltip, useIssueSaveShortcut } from "../lib/issue-shortcuts";
import { useIssueCreationHandler } from "../lib/issue-creation";
import { useProjectTags } from "../lib/issue-tags";
import { confirmUnsavedChanges } from "../lib/unsaved-changes";
import {
  validateBody,
  validateIssueBody,
} from "../lib/validation";

import "./issue-loading.css";
import "./issue-detail.css";

/** A date as GitHub writes it beside an event: "Dec 10, 2026". The exact time is in the title. */
function shortDate(at: string) {
  return new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function DuplicateIssueLink({ id }: { id: string }) {
  const [target, setTarget] = useState<Issue | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void api<IssueDetail>(`/api/issues/${id}`, { signal: controller.signal }).then(result => setTarget(result.issue)).catch(() => {});
    return () => controller.abort();
  }, [id]);
  return target ? <Link to={issuePath(target)}>!{target.number}</Link> : <span>an unavailable issue</span>;
}

export function DetailPage() {
  const { number, workspaceSlug } = useParams();
  return <IssueDetails key={`${workspaceSlug}:${number}`} id={number || ""} byNumber />;
}

/** Linked work: plugin actions and the buttons tools attach, then plugin links and
 * tool badges, tool links and tool metadata. Each part shows only when it has something. */
function LinkedWork({ issue, comments, archived }: { issue: Issue; comments: Comment[]; archived: boolean }) {
  const annotations = useIssueAnnotations(issue.id);
  return <section className="issue-linked-work" aria-label="Linked work">
    <div className="issue-linked-work-header">
      <h2 className="issue-relations-subheading">Linked work</h2>
      <div className="issue-linked-work-actions">
        {!archived && <PluginIssueActions issue={issue} comments={comments} />}
        <AnnotationButtons annotations={annotations} />
      </div>
    </div>
    <ExternalLinks issue={issue} />
    <AnnotationLinks annotations={annotations} />
    <AnnotationMetadata annotations={annotations} />
  </section>;
}

type IssueDetailsProps = {
  id: string;
  byNumber?: boolean;
  embedded?: boolean;
  panelActions?: ReactNode;
  boards?: Record<string, BoardSettings>;
  existingTags?: string[];
  onSaved?: (issue: Issue) => void;
  onCreated?: (issue: Issue) => void;
  onRelationshipsChanged?: () => void;
  /** Board automation may update issue state, tags and comments behind an open preview. */
  refreshRevision?: number;
  onBoardChanged?: (projectId: string, board: BoardSettings) => void;
  onPendingChange?: (pending: boolean) => void;
  /** The issue was permanently deleted. Collections remove it, close the panel
   * and refresh workspace counts; without a handler the full page refreshes them
   * and returns to the issue's project or All issues. */
  onDeleted?: (issue: DeletedIssue) => void;
};

/** Keep the last editor mounted until the next request resolves. Deferring just
 * the id would not defer effect-based network loading (there is no Suspense data
 * source here). Only a successful response replaces the keyed editor/draft. */
export function IssueDetails(props: IssueDetailsProps) {
  const { id } = props;
  const [detail, setDetail] = useState<IssueDetail | null>(null);
  const [request, setRequest] = useState<{ id: string; error: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const { markIssueRead } = useNotifications();
  const current = props.byNumber ? String(detail?.issue.number) === id : detail?.issue.id === id;
  const error = request?.id === id ? request.error : "";
  const loading = !current && !error;
  const stale = !!detail && !current;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setRequest(null);
    // A rapid switch back to the still-mounted issue needs no new request.
    if (current) return;
    api<IssueDetail>(`/api/issues/${props.byNumber ? "by-number/" : ""}${id}`, { signal: controller.signal })
      .then((result) => {
        if (active) {
          setDetail(result);
          setRequest({ id, error: "" });
          // Opening an issue (page or side panel) reads its notifications.
          markIssueRead(result.issue.id);
        }
      })
      .catch((cause) => {
        if (active) setRequest({ id, error: message(cause) });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [id, retry]);

  useLayoutEffect(() => {
    // Reset the panel scroll only when the new issue is actually ready, not
    // while the previous content is still being displayed.
    content.current?.closest(".issue-detail-scroll")?.scrollTo({ top: 0 });
  }, [detail?.issue.id]);

  return (
    <div className="issue-detail-loader" aria-busy={loading}>
      {(!detail || stale) && props.embedded && <header className="issue-detail-header">
        <strong>{loading ? "Loading issue…" : "Issue unavailable"}</strong>
        <div className="issue-window-actions">{props.panelActions}</div>
      </header>}
      {detail && loading && (
        <div className="issue-load-progress" role="status" aria-label="Loading issue">
          <span className="sr-only">Loading issue…</span>
        </div>
      )}
      {error && (
        <div className="issue-load-error">
          <ErrorNotice error={`Could not load the selected issue: ${error}`} />
          {stale && <p className="muted">The previous issue is shown below. Select another issue or retry.</p>}
          <Button onClick={() => { setRequest(null); setRetry((value) => value + 1); }}>Retry</Button>
        </div>
      )}
      {!detail && loading && <Loading />}
      <div
        ref={content}
        className={`issue-detail-content${stale ? " is-stale" : ""}`}
        inert={stale}
      >
        {detail && (
          <IssueDetailForm
            {...props}
            key={detail.issue.id}
            id={detail.issue.id}
            initialDetail={detail}
            onPendingChange={current ? props.onPendingChange : undefined}
          />
        )}
      </div>
    </div>
  );
}

function IssueDetailForm({
  id,
  embedded = false,
  onSaved,
  onCreated,
  onRelationshipsChanged,
  refreshRevision = 0,
  onBoardChanged,
  onPendingChange,
  onDeleted,
  initialDetail,
  existingTags,
  panelActions,
  boards,
}: IssueDetailsProps & { initialDetail: IssueDetail }) {
  const { user, users, projects, refresh, workspace } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const canCreate = canCreateInWorkspace(workspace) || projects.some(project => !project.archivedAt && canCreateIssues(project.access));
  const [issue, setIssue] = useState<Issue>(initialDetail.issue);
  const [persisted, setPersisted] = useState<Issue>(initialDetail.issue);
  const [comments, setComments] = useState<Comment[]>(initialDetail.comments);
  const [editing, setEditing] = useState(initialDetail.issue.state === "draft");
  // Votes change only the rank, never the body draft or the saved baseline.
  useIssueRankUpdates((issueId, rank) => {
    if (issueId === id) setIssue((current) => current.rank === rank ? current : { ...current, rank });
  });
  const [historyRevision, setHistoryRevision] = useState(0);
  const [relationshipRevision, setRelationshipRevision] = useState(0);
  const [busyRelationships, setBusyRelationships] = useState<string[]>([]);
  const relationshipBusyChanged = useCallback((list: string, busy: boolean) => {
    setBusyRelationships(current => busy ? current.includes(list) ? current : [...current, list] : current.filter(item => item !== list));
  }, []);
  function relatedIssuesChanged(updated: Issue[]) {
    // A dependency action may choose this very issue as its existing parent.
    // The action is guarded while this editor is dirty; accept its saved baseline.
    const current = updated.find(item => item.id === issue.id);
    if (current) { setIssue(current); setPersisted(current); setHistoryRevision(value => value + 1); }
    updated.forEach(item => onSaved?.(item));
    setRelationshipRevision(value => value + 1);
    onRelationshipsChanged?.();
  }
  function dependentAdded(updated: Issue[]) {
    // Make dependency of… saves only the chosen issue, never this body, so drafts
    // stay. This issue can inherit that issue's deadline: reload its metadata.
    updated.forEach(item => onSaved?.(item));
    void refreshActivity();
  }
  const refreshHistory = () => { setHistoryRevision((value) => value + 1); onRelationshipsChanged?.(); };
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [changingState, setChangingState] = useState(false);
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);
  const [pendingComments, setPendingComments] = useState(() => new Set<string>());
  const onCommentPendingChange = useCallback((id: string, pending: boolean) => {
    setPendingComments(current => {
      if (current.has(id) === pending) return current;
      const next = new Set(current);
      if (pending) next.add(id); else next.delete(id);
      return next;
    });
  }, []);
  const notify = useNotification();
  const [placementMoving, setMoving] = useState(false);
  const [deadlineState, setDeadlineState] = useState({ dirty: false, busy: false });
  const moving = placementMoving || deadlineState.busy;
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [creating, setCreating] = useState(false);
  const [newTags, setNewTags] = useState<string[]>([]);
  const project = projects.find((p) => p.id === issue.projectId);
  const archived = !!project?.archivedAt || issue.access !== "full";
  const catalog = useProjectTags(project?.slug, issue.projectId === initialDetail.issue.projectId ? existingTags : undefined);
  const tags = [...new Set([...catalog, ...persisted.labels, ...newTags])];
  const dirty = issue.body !== persisted.body;
  // Once deleted, nothing of the issue remains to save or protect.
  const [deleted, setDeleted] = useState<DeletedIssue | null>(null);
  useIssueSaveShortcut(form, dirty && !busy && !posting && !changingState && !moving && !archived && !deleted, id);
  useIssueCreationHandler(() => setCreating(true), !embedded && !deleted);
  const unsaved = dirty || deadlineState.dirty || !!comment.trim() || pendingComments.size > 0;
  const working = busy || posting || changingState || moving || busyRelationships.length > 0;
  const pending = !deleted && (unsaved || working);
  function canEditDependencies() {
    if (!pending) return true;
    notify("Save or discard your pending edits before changing dependencies.", "error");
    return false;
  }
  useWorkspaceDraftGuard(pending, !deleted && working, false, embedded);
  useEffect(() => {
    onPendingChange?.(pending);
    return () => onPendingChange?.(false);
  }, [pending, onPendingChange]);
  // After the unsaved-changes guards above have been released.
  useEffect(() => {
    if (!deleted) return;
    notify(`Deleted issue !${deleted.number}.`);
    if (onDeleted) { onDeleted(deleted); return; }
    void refresh().catch((cause) => notify(`Issue deleted, but workspace counts could not refresh: ${message(cause)}`, "error"));
    navigate(project && !project.archivedAt ? projectPath(project) : workspacePath(persisted.workspaceSlug, "/issues"), { replace: true });
  }, [deleted]);
  function update(p: Partial<Issue>) {
    setIssue((v) => (v ? { ...v, ...p } : v));
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!dirty || submitting.current || busy || posting || changingState || moving || archived || form.current?.closest("[inert]")) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const { body } = issue;
      validateIssueBody(body);
      const result = await api<{ issue: Issue }>(`/api/issues/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          body,
        }),
      });
      setIssue(result.issue);
      setPersisted(result.issue);
      if (result.issue.state !== "draft") setEditing(false);
      refreshHistory();
      onSaved?.(result.issue);
      notify("Changes saved");
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  // Lifecycle actions preserve unsaved body edits. A close can post the comment atomically.
  function lifecycleChanged(updated: Issue) {
    const { state, closedAt, closedById, closeReason, duplicateOfId, updatedAt, taggedUserIds, deadlineAt, deadline } = updated;
    const lifecycle = { state, closedAt, closedById, closeReason, duplicateOfId, updatedAt, taggedUserIds, deadlineAt, deadline };
    setIssue((current) => ({ ...current, ...lifecycle }));
    setPersisted((current) => ({ ...current, ...lifecycle }));
    refreshHistory();
    onSaved?.(updated);
  }
  async function closeIssue(reason: IssueCloseReason, duplicateOfId?: string, includeComment = true) {
    if (submitting.current || busy || posting || changingState || moving || archived || issue.state !== "open") return false;
    submitting.current = true;
    setChangingState(true);
    setError("");
    try {
      const closingComment = includeComment ? comment : "";
      if (closingComment.trim()) validateBody(closingComment);
      const result = await api<{ issue: Issue; comment?: Comment }>(`/api/issues/${id}/close`, {
        method: "POST",
        body: JSON.stringify({ reason, duplicateOfId, ...(closingComment.trim() ? { comment: closingComment } : {}) }),
      });
      if (result.comment) setComments((current) => [...current, result.comment!]);
      if (includeComment) setComment("");
      lifecycleChanged(result.issue);
      notify(result.comment ? "Issue closed with comment" : "Issue closed");
      void refresh().catch((cause) => setError(`Issue closed, but workspace counts could not refresh: ${message(cause)}`));
      return true;
    } catch (cause) {
      setError(message(cause));
      return false;
    } finally {
      submitting.current = false;
      setChangingState(false);
    }
  }
  async function changeState(state: IssueState) {
    if (submitting.current || busy || posting || changingState || moving || archived || (issue.state === "draft" && dirty)) return;
    submitting.current = true;
    setChangingState(true);
    setError("");
    try {
      const result = await api<{ issue: Issue }>(`/api/issues/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ state }),
      });
      lifecycleChanged(result.issue);
      notify(issue.state === "draft" ? "Issue published" : state === "closed" ? "Issue closed" : "Issue reopened");
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      submitting.current = false;
      setChangingState(false);
    }
  }
  const metadataRequest = useRef<AbortController | null>(null);
  const latestEditor = useRef({ issue, persisted, pendingComments });
  latestEditor.current = { issue, persisted, pendingComments };
  useEffect(() => () => metadataRequest.current?.abort(), []);
  async function refreshActivity() {
    refreshHistory();
    metadataRequest.current?.abort();
    const controller = new AbortController();
    metadataRequest.current = controller;
    try {
      const { issue: updated, comments: updatedComments } = await api<IssueDetail>(`/api/issues/${id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const latest = latestEditor.current;
      if (latest.persisted.updatedAt > updated.updatedAt) return;
      // Board triggers can change state/body/tags and post comments. Refresh the
      // actual issue without replacing a user's unsaved editor/comment draft.
      if (latest.issue.body !== latest.persisted.body && updated.body !== latest.persisted.body) setError("This issue’s text changed after a board action. Any unsaved draft is preserved; review the latest issue before saving over those changes.");
      setIssue((current) => ({ ...updated, body: current.body !== latest.persisted.body ? current.body : updated.body }));
      setPersisted(updated);
      setComments(current => updatedComments.map(item => latest.pendingComments.has(item.id) ? current.find(comment => comment.id === item.id) ?? item : item));
      setRelationshipRevision(value => value + 1);
      onSaved?.(updated);
    } catch (cause) {
      if (!controller.signal.aborted) setError(`Change saved, but issue activity could not refresh: ${message(cause)}`);
    }
  }
  const lastRefreshRevision = useRef(refreshRevision);
  useEffect(() => {
    if (lastRefreshRevision.current === refreshRevision) return;
    lastRefreshRevision.current = refreshRevision;
    void refreshActivity();
  }, [refreshRevision]);
  function commentIssueChanged(updated: Issue) {
    refreshHistory();
    // Comment mentions update associations without replacing an unsaved issue draft.
    setIssue((current) => current ? { ...current, taggedUserIds: updated.taggedUserIds, updatedAt: updated.updatedAt, deadlineAt: updated.deadlineAt, deadline: updated.deadline } : current);
    setPersisted((current) => current ? { ...current, taggedUserIds: updated.taggedUserIds, updatedAt: updated.updatedAt, deadlineAt: updated.deadlineAt, deadline: updated.deadline } : current);
    onSaved?.(updated);
  }
  async function post(e: FormEvent) {
    e.preventDefault();
    if (!comment.trim() || submitting.current || busy || posting || changingState || moving || archived) return;
    submitting.current = true;
    setPosting(true);
    setError("");
    try {
      validateBody(comment);
      const result = await api<{ comment: Comment; issue: Issue }>(
        `/api/issues/${id}/comments`,
        { method: "POST", body: JSON.stringify({ body: comment }) },
      );
      setComments((v) => [...v, result.comment]);
      commentIssueChanged(result.issue);
      setComment("");
    } catch (e) {
      setError(message(e));
    } finally {
      submitting.current = false;
      setPosting(false);
    }
  }
  const draft = issue.state === "draft";
  const closed = issue.state === "closed";
  const inEditMode = !archived && (editing || dirty || draft);
  const closer = users.find((u) => u.id === issue.closedById)?.name;
  const authorName = users.find((u) => u.id === issue.authorId)?.name || "a teammate";
  const statusShortcutDisabled = busy || posting || changingState || moving || pendingComments.size > 0;
  function goBack() {
    if (!confirmUnsavedChanges()) return;
    if (location.key !== "default") {
      navigate(-1);
    } else {
      navigate(project && !project.archivedAt ? projectPath(project) : workspacePath(persisted.workspaceSlug, "/issues"));
    }
  }
  function reopenHeaderState() {
    if (statusShortcutDisabled || archived || draft || form.current?.closest("[inert]")) return;
    // Unlike the discussion footer, the header never submits or clears a comment draft.
    if (closed) void changeState("open");
  }
  if (deleted) return <div className="detail-container has-integrated-nav-trigger">
    <header className="issue-detail-header">
      <p role="status" className="muted">Issue !{deleted.number} was deleted.</p>
      <div className="issue-window-actions">{panelActions}</div>
    </header>
  </div>;
  const stateControl = !archived && !draft && !closed ? <CloseIssueButton issueId={id} variant="badge" size={embedded ? "small" : "medium"} hasComment={false}
    disabled={statusShortcutDisabled} closing={changingState}
    onClose={(reason, duplicateOfId) => {
      if (statusShortcutDisabled || form.current?.closest("[inert]")) return Promise.resolve(false);
      // Header actions never submit or clear the discussion draft.
      return closeIssue(reason, duplicateOfId, false);
    }} /> : <IssueStateBadge state={issue.state} closeReason={issue.closeReason} size={embedded ? "small" : "medium"}
    onReopen={archived ? undefined : reopenHeaderState} disabled={statusShortcutDisabled} />;
  // The title stands on its own above the issue, so the description box leaves out the heading it came from.
  const description = bodyAfterLeadingTitle(issue.body) ?? issue.body;
  const taggedPeople = issue.taggedUserIds.map((userId) => ({ id: userId, name: users.find((member) => member.id === userId)?.name ?? "" }));
  return (
    <div className={`detail-container${!embedded ? " has-integrated-nav-trigger is-standalone-detail" : ""}`}>
      <header className="issue-detail-header">
        <div className="detail-title">
          {!embedded && (
            <button type="button" className="icon-button issue-back-button" aria-label="Back to issues" title="Back" onClick={goBack}>
              <ArrowLeft size={16} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
          {!embedded && <nav className="breadcrumbs" aria-label="Breadcrumb">
            <Link to={workspacePath(issue.workspaceSlug, "/projects")}>Projects</Link>
            <span className="breadcrumb-separator" aria-hidden="true">/</span>
            {project ? <Link to={projectPath(project)}>{project.name}</Link> : <span>No project</span>}
            <span className="breadcrumb-separator" aria-hidden="true">/</span>
          </nav>}
          <h2><Link className="issue-permalink" data-issue-hover-card="off" to={issuePath(issue)} aria-label={`Issue !${issue.number}`}>!{issue.number}</Link></h2>
          {embedded && <IssueVote issue={issue} />}
        </div>
        <div className="issue-window-actions">
          {!archived && !inEditMode && (
            <Button type="button" variant="ghost" className="issue-edit-inline" onClick={() => setEditing(true)} title="Edit issue">
              <Pencil size={14} strokeWidth={1.9} aria-hidden="true" /><span>Edit</span>
            </Button>
          )}
          {!draft && <ShareIssue issue={issue} />}
          <IssueActionsMenu
            issue={persisted}
            comments={comments}
            body={issue.body}
            canEdit={!archived}
            isEditing={inEditMode}
            onEdit={() => setEditing(true)}
            onNewIssue={!embedded && !archived && canCreate ? () => setCreating(true) : undefined}
            unsavedChanges={unsaved}
            onDeleted={setDeleted}
            lockReason={working ? "Wait for the current change to finish before deleting this issue." : undefined}
          />
          {panelActions}
        </div>
      </header>
      {archived && (
        <p className="read-only-note">
          <Archive size={15} />
          <span>
            {project?.archivedAt ? "This issue belongs to an archived project and is read-only." : "You have read-only access to this issue."}{" "}
            {!embedded && project?.archivedAt && project.access === "full" && (
              <Link to={projectPath(project)}>
                Restore the project to make changes.
              </Link>
            )}
          </span>
        </p>
      )}
      <ErrorNotice error={error} />
      {/* GitHub's issue header: the title and key, then the state and who opened the issue when. */}
      <div className="issue-title-block">
        <h1 className="issue-title"><bdi>{issue.title}</bdi> <span className="issue-title-number">!{issue.number}</span></h1>
        <div className="issue-title-meta">
          {stateControl}
          <p className="issue-title-summary">
            <strong>{authorName}</strong> opened this issue on <time dateTime={issue.createdAt} title={new Date(issue.createdAt).toLocaleString()}>{shortDate(issue.createdAt)}</time>
            {issue.closedAt && <> · closed{closer && <> by <strong>{closer}</strong></>} on <time dateTime={issue.closedAt} title={new Date(issue.closedAt).toLocaleString()}>{shortDate(issue.closedAt)}</time></>}
            {issue.duplicateOfId && <> · duplicate of <DuplicateIssueLink id={issue.duplicateOfId} /></>}
            {comments.length > 0 && <> · {comments.length} {comments.length === 1 ? "comment" : "comments"}</>}
          </p>
        </div>
      </div>
      <div className="issue-layout">
        {/* The full page shows the fields as a sidebar beside the issue; the board's side panel as a strip under the title. */}
        <aside className="issue-properties-strip" aria-label="Issue details">
          <div className="issue-fields">
            <IssuePlacementControls issue={persisted} board={issue.projectId ? boards?.[issue.projectId] : undefined}
              disabled={archived || busy || changingState || posting} onBusyChange={setMoving}
              onMoved={(updated) => {
                setIssue((current) => ({ ...updated, body: current.body }));
                setPersisted(updated);
                refreshHistory();
                setNewTags([]);
                onSaved?.(updated);
                notify("Issue moved");
              }}
              onBoardChanged={(projectId, board) => { void refreshActivity(); onBoardChanged?.(projectId, board); notify("Board placement updated"); }} />
            <div className="issue-field"><span className="issue-field-label">Deadline</span>
              <IssueDeadlineControl issue={persisted} readOnly={archived}
                disabled={busy || changingState || posting || placementMoving || busyRelationships.length > 0}
                onStateChange={setDeadlineState} onSaved={(updated) => {
                  setIssue(current => ({ ...updated, body: current.body !== persisted.body ? current.body : updated.body }));
                  setPersisted(updated);
                  refreshHistory();
                  onSaved?.(updated);
                  notify("Deadline updated");
                }} /></div>
            {!embedded && <>
              <div className="issue-field"><span className="issue-field-label">Rank</span><IssueVote issue={issue} /></div>
              <div className="issue-field issue-field-extra"><span className="issue-field-label">Tags</span>
                {persisted.labels.length > 0
                  ? <span className="issue-meta">{persisted.labels.map((label) => <span key={label} className="tag">{label}</span>)}</span>
                  : <span className="issue-field-empty">None yet</span>}</div>
              <div className="issue-field issue-field-extra"><span className="issue-field-label">Tagged</span>
                {taggedPeople.length > 0
                  ? <ul className="issue-field-people">{taggedPeople.map((person) => <li key={person.id}><Avatar name={person.name} id={person.name ? person.id : null} size="small" /><span>{person.name || "Unknown user"}</span></li>)}</ul>
                  : <span className="issue-field-empty">No one</span>}</div>
              <div className="issue-field issue-field-extra"><span className="issue-field-label">Updated</span>
                <time dateTime={issue.updatedAt} title={new Date(issue.updatedAt).toLocaleString()}>{shortDate(issue.updatedAt)}</time></div>
            </>}
          </div>
        </aside>
        <div className="issue-main">
          <form ref={form} onSubmit={save} className="detail-form">
            {/* Linked status pills only when external links exist. */}
            <div className="issue-quick-links">
              <ExternalLinks issue={persisted} compact />
            </div>
            {draft && <p className="read-only-note issue-draft-note">Only you can see this draft, while you have access to its project. Publishing shares the saved issue, comments and history with members whose permissions allow reading it and cannot be undone. Save any changes before publishing.</p>}
            <fieldset
              disabled={busy || changingState}
              inert={busy || changingState}
              className={archived ? "is-read-only" : undefined}
            >
              {/* The description is the first comment of the timeline, as on GitHub. */}
              {!inEditMode ? (
                <article
                  className="comment issue-description"
                  aria-label="Issue"
                  onDoubleClick={archived ? undefined : (event) => {
                    if ((event.target as Element).closest("a, button, input")) return;
                    setEditing(true);
                  }}
                >
                  <Avatar name={authorName} id={issue.authorId} size="large" className="comment-avatar" />
                  <div className="comment-box">
                    <header className="comment-header">
                      <Avatar name={authorName} id={issue.authorId} size="small" className="comment-header-avatar" />
                      <strong>{authorName}</strong>
                      <span className="comment-header-action">opened on</span>
                      <time dateTime={issue.createdAt} title={new Date(issue.createdAt).toLocaleString()}>{shortDate(issue.createdAt)}</time>
                    </header>
                    <div className="comment-body issue-read-surface">
                      {description.trim()
                        ? <Markdown mentionUsers={users}>{description}</Markdown>
                        : <p className="issue-no-description">No description provided.</p>}
                    </div>
                  </div>
                </article>
              ) : (
                <div className="comment issue-description is-editing">
                  <Avatar name={user.name} id={user.id} size="large" className="comment-avatar" />
                  <div className="comment-editor">
                    <RichEditor
                      value={issue.body}
                      onChange={(body) => update({ body })}
                      mentionUsers={users}
                      existingTags={tags}
                      ariaLabel="Issue"
                      initialMode="write"
                      autoFocus={!draft}
                      toolbarActions={<>
                        <CopyIssueBody body={issue.body} iconOnly />
                        {draft && <Button type="button" variant="secondary" className="editor-save-btn"
                          disabled={busy || posting || changingState || moving || dirty}
                          onClick={() => void changeState("open")}>
                          <CircleCheck size={13} />{changingState ? "Publishing…" : "Publish"}
                        </Button>}
                        {!draft && (dirty ? (
                          <Button type="button" variant="ghost" className="editor-discard-btn" disabled={busy || posting || changingState || moving}
                            onClick={() => { update({ body: persisted.body }); setEditing(false); notify("Body changes discarded"); }}>
                            Discard
                          </Button>
                        ) : (
                          <Button type="button" variant="ghost" className="editor-discard-btn" disabled={busy || posting || changingState || moving}
                            onClick={() => setEditing(false)}>
                            Cancel
                          </Button>
                        ))}
                        <Button variant="primary" className="editor-save-btn" disabled={!dirty || busy || posting || changingState || moving} title={saveIssueTooltip()} aria-keyshortcuts={SAVE_ISSUE_KEYS}>
                          <Save size={13} strokeWidth={1.9} />
                          {busy ? "Saving…" : "Save"}
                        </Button>
                      </>}
                      placeholder="What needs to happen? Just start writing…"
                    />
                  </div>
                </div>
              )}
            </fieldset>
          </form>
          <div className="issue-relations-block">
            <LinkedWork issue={persisted} comments={comments} archived={archived} />
            {!draft && <IssueDependenciesSection issue={persisted} readOnly={archived} disabled={busy || changingState || moving || posting || busyRelationships.length > 0}
              revision={historyRevision + relationshipRevision} onRefresh={onRelationshipsChanged} canNavigate={confirmUnsavedChanges} canEditDependencies={canEditDependencies}
              onIssuesChanged={relatedIssuesChanged} onDependentAdded={dependentAdded} onBoardChanged={onBoardChanged} onBusyChange={relationshipBusyChanged} />}
            {!draft && <IssueBacklinksSection issue={persisted} disabled={busy || changingState || moving || posting || busyRelationships.length > 0}
              revision={historyRevision + relationshipRevision} canNavigate={confirmUnsavedChanges} canEditDependencies={canEditDependencies}
              onIssuesChanged={relatedIssuesChanged} onBoardChanged={onBoardChanged} onBusyChange={relationshipBusyChanged} />}
          </div>
          <section className="comments">
            {comments.length > 0 && <h2>
              <MessageSquare size={16} /> Discussion{" "}
              <span className="count">{comments.length}</span>
            </h2>}
            {comments.length > 0 && <div className="comment-timeline">
              {comments.map((c) => (
                <CommentItem
                  key={c.id}
                  comment={c}
                  readOnly={archived}
                  onIssueChange={commentIssueChanged}
                  onPendingChange={onCommentPendingChange}
                  onUpdate={(updated) =>
                    setComments((v) =>
                      v.map((item) => (item.id === updated.id ? updated : item)),
                    )
                  }
                  onDelete={() =>
                    setComments((v) => v.filter((item) => item.id !== c.id))
                  }
                />
              ))}
            </div>}
            {!archived && (
              <form className="comment comment-composer" onSubmit={post}>
                <Avatar name={user.name} id={user.id} size="large" className="comment-avatar" />
                <fieldset disabled={posting || changingState || busy || moving}>
                  <legend className="sr-only">Add a comment</legend>
                  <div inert={posting || changingState || busy || moving}>
                  <RichEditor
                    value={comment}
                    onChange={setComment}
                    mentionUsers={users}
                    placeholder="Share an update or ask a question…"
                    minimal
                  />
                  </div>
                  <div className="form-actions comment-actions">
                    {!draft && (closed ? <Button type="button" variant="secondary" onClick={() => void changeState("open")}>
                      <RotateCcw size={16} />{changingState ? "Reopening…" : "Reopen issue"}
                    </Button> : <CloseIssueButton issueId={id} hasComment={!!comment.trim()}
                      disabled={posting || changingState || busy || moving} closing={changingState} onClose={closeIssue} />)}
                    <Button disabled={posting || !comment.trim()}>
                      {posting ? "Posting…" : "Post comment"}
                    </Button>
                  </div>
                </fieldset>
              </form>
            )}
          </section>
          <IssueHistory issueId={id} revision={historyRevision} />
        </div>
      </div>
      {creating && <CreateIssueDialog project={archived ? null : project} existingTags={archived ? undefined : tags} onBoardChanged={onBoardChanged}
        onCreated={(created) => { setNewTags((current) => [...new Set([...current, ...created.labels])]); void refresh().catch((cause) => setError(message(cause))); }}
        onClose={() => setCreating(false)}
        canViewIssue={confirmUnsavedChanges} />}
    </div>
  );
}
