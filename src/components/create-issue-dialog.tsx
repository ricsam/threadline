import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import type { BoardSettings, Issue, Project } from "../../shared/types";
import { orderedLanes } from "../../shared/board";
import { canCreateIssues } from "../../shared/access";
import { api, message } from "../lib/api";
import { validateIssueBody } from "../lib/validation";
import { useWorkspace, WorkspaceSelector, issuePath, workspacePath, canCreateInWorkspace, useWorkspaceDraftGuard } from "../lib/workspace";
import { useProjectTags } from "../lib/issue-tags";
import { confirmUnsavedChanges } from "../lib/unsaved-changes";
import { CREATE_ISSUE_KEYS, createIssueTooltip, useCreateIssueShortcut, useIssueSaveShortcut } from "../lib/issue-shortcuts";
import { creationLane, creationProject, readCreationPreferences, rememberCreationSelection } from "../lib/issue-creation-preferences";
import { useMobileComposerViewport } from "../lib/use-mobile-composer-viewport";
import { RichEditor } from "./rich-editor";
import { ThemePicker } from "./theme-picker";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import { ToastViewport, useNotification } from "./ui/snackbar";
import { SearchableSelect, type SelectOption } from "./ui/searchable-select";
import "./issue-placement-controls.css";

export function CreateIssueDialog({
  project,
  initialBody = "",
  initialLane,
  placementNotice,
  disabled = false,
  onClosed,
  onCreated,
  onClose,
  canViewIssue,
  onViewIssue,
  existingTags,
  onBoardChanged,
  standalone = false,
  onSignOut,
}: {
  standalone?: boolean;
  onSignOut?: () => void;
  project?: Project | null;
  /** Initial Markdown for a new issue, including optional dependency references. */
  initialBody?: string;
  /** Project-board placement for this launch only; saved-board lanes stay independent. */
  initialLane?: string;
  placementNotice?: ReactNode;
  /** Pause submission while the caller persists a previous creation's placement. */
  disabled?: boolean;
  onClosed?: () => void;
  existingTags?: string[];
  onCreated: (issue: Issue) => void;
  onBoardChanged?: (projectId: string, board: BoardSettings) => void;
  onClose: () => void;
  canViewIssue: () => boolean;
  onViewIssue?: (issue: Issue, source: HTMLAnchorElement) => void;
}) {
  const { user, users, projects: allProjects, workspace } = useWorkspace();
  const { mobile, style: viewportStyle } = useMobileComposerViewport(!standalone);
  const projects = allProjects.filter(candidate => canCreateIssues(candidate.access));
  const canCreateUnassigned = canCreateInWorkspace(workspace);
  // Preserve the existing Default workspace preferences; new workspaces use independent keys.
  const preferenceKey = workspace?.id === "default" ? user.id : `${user.id}:${workspace?.id}`;
  const canCreate = canCreateUnassigned || projects.some(candidate => !candidate.archivedAt);
  const canSubmit = canCreate && !disabled;
  const notify = useNotification();
  const [projectId, setProjectId] = useState(() => creationProject(projects, readCreationPreferences(preferenceKey).projectId, project) || (canCreateUnassigned ? "" : projects.find(p => !p.archivedAt)?.id ?? ""));
  const selectedProject = projects.find((candidate) => candidate.id === projectId && !candidate.archivedAt);
  const [requestedLane, setLane] = useState(() => (projectId === project?.id ? initialLane : undefined) ?? readCreationPreferences(preferenceKey).lanes[projectId] ?? "");
  const [boardResult, setBoardResult] = useState<{ projectId: string; board?: BoardSettings; error?: string } | null>(null);
  const [boardRetry, setBoardRetry] = useState(0);
  const board = boardResult?.projectId === projectId ? boardResult.board : undefined;
  const boardError = boardResult?.projectId === projectId ? boardResult.error : undefined;
  const [state, setState] = useState<"open" | "draft">("open");
  const draft = state === "draft";
  const lane = draft ? "" : creationLane(board, requestedLane);
  const lanes = board ? orderedLanes(board.lanes, board.customLanes, board.laneLabels) : [];
  const laneLabel = !board ? (boardError ? "Unavailable" : "Loading…") : lanes.find(item => item.value === lane)?.label || "Not on project board";
  const awaitingRememberedLane = !draft && !!selectedProject && !!requestedLane && !board;
  useEffect(() => {
    if (projectId && !selectedProject) { setProjectId(""); setLane(""); }
  }, [projectId, selectedProject]);
  useEffect(() => {
    if (!selectedProject) return;
    const controller = new AbortController();
    let active = true;
    setBoardResult(null);
    api<{ board: BoardSettings }>(`/api/projects/${encodeURIComponent(selectedProject.slug)}/board`, { signal: controller.signal })
      .then(({ board }) => { if (active) setBoardResult({ projectId, board }); })
      .catch((cause) => { if (active) setBoardResult({ projectId, error: message(cause) }); });
    return () => { active = false; controller.abort(); };
  }, [projectId, selectedProject?.slug, boardRetry]);
  const catalog = useProjectTags(selectedProject?.slug, projectId === (project?.id ?? "") ? existingTags : undefined);
  const [createdTags, setCreatedTags] = useState<string[]>([]);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [body, setBody] = useState(initialBody);
  useWorkspaceDraftGuard(!!body.trim() || busy);
  const [created, setCreated] = useState<Issue | null>(null);
  const [showNotice, setShowNotice] = useState(false);
  const dismissNotice = useCallback(() => setShowNotice(false), []);
  function close() {
    if (submitting.current || body.trim() && !window.confirm("Discard the new issue draft?")) return;
    if (created && showNotice) {
      // Preserve the page's sidebar/draft guard on the originating route. Once
      // that route has changed, use the link normally rather than stale setters.
      const originPath = window.location.pathname;
      const dismiss = notify(`Issue !${created.number} created.`, "success", undefined,
        <div className="issue-created-actions"><Link to={issuePath(created)} onClick={(event) => {
          if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            if (window.location.pathname === originPath) {
              if (!canViewIssue()) { event.preventDefault(); return; }
              if (onViewIssue) { event.preventDefault(); onViewIssue(created, event.currentTarget); }
            }
            dismiss();
          }
        }}>View issue</Link></div>);
    }
    onClose();
  }
  const fields = useRef<HTMLDivElement>(null);
  const editorFields = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useIssueSaveShortcut(form, canSubmit && !busy && !awaitingRememberedLane && !!body.trim());
  useCreateIssueShortcut(form, canSubmit && !busy && !awaitingRememberedLane && !!body.trim());
  useEffect(() => {
    // Autofocus can scroll just the editable surface into view; keep its tabs
    // and formatting controls visible at the start of each fresh draft too.
    fields.current?.scrollTo({ top: 0 });
    editorFields.current?.scrollTo({ top: 0 });
  }, [created]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !canSubmit || awaitingRememberedLane || !selectedProject && !canCreateUnassigned) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      validateIssueBody(body);
      if (initialBody && /^\s*\*{1,2}Depends on:\*{1,2}/i.test(body)) throw new Error("Add a meaningful title above the dependency list before creating the issue.");
      const { issue, board: createdBoard } = await api<{ issue: Issue; board?: BoardSettings }>(
        selectedProject ? `/api/projects/${encodeURIComponent(selectedProject.slug)}/issues` : "/api/issues",
        {
          method: "POST",
          body: JSON.stringify({ body, state, ...(selectedProject && lane ? { lane } : {}) }),
        },
      );
      setCreated(issue);
      setShowNotice(true);
      setBody("");
      setCreatedTags((current) => [...new Set([...current, ...issue.labels])]);
      onCreated(issue);
      if (createdBoard && issue.projectId) onBoardChanged?.(issue.projectId, createdBoard);
    } catch (cause) {
      setError(message(cause));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function viewIssue(event: MouseEvent<HTMLAnchorElement>) {
    if (submitting.current) {
      event.preventDefault();
      return;
    }
    // New-tab/modifier clicks leave the current draft in place.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (!confirmUnsavedChanges() || !canViewIssue()) {
      event.preventDefault();
      return;
    }
    if (created && onViewIssue) {
      event.preventDefault();
      onViewIssue(created, event.currentTarget);
    } else {
      onClose();
    }
  }

  const content = <>
      {standalone && <header className="standalone-create-header">
        <h1>Create issue</h1>
        <nav aria-label="Composer">
          <ThemePicker />
          <a href={workspacePath(workspace!.slug)} target="_blank" rel="noopener noreferrer">Open workspace</a>
          <Button type="button" variant="ghost" disabled={busy} onClick={onSignOut}>Sign out</Button>
        </nav>
      </header>}
      {standalone && <WorkspaceSelector disabled={busy} />}
      {!canCreateUnassigned && !projects.some(p => !p.archivedAt) && <p className="read-only-note">You have read-only access. Choose a workspace where you can create issues.</p>}
      <form ref={form} onSubmit={create} className="create-issue-form" aria-busy={busy}>
        <div ref={fields} className="create-issue-fields">
          <fieldset disabled={busy || !canCreate} inert={busy || !canCreate} className="form-stack">
            <div className="issue-placement-pickers" role="group" aria-label="Issue options">
              <CreationSelect label="Project" value={projectId} summary={selectedProject?.name || "No project"}
                disabled={busy || !canCreate} onChange={(next) => {
                  setProjectId(next);
                  setLane(readCreationPreferences(preferenceKey).lanes[next] ?? "");
                  if (!project) rememberCreationSelection(preferenceKey, { projectId: next });
                  setCreatedTags([]);
                }} options={[
                  ...(canCreateUnassigned ? [{ value: "", label: "No project" }] : []),
                  ...projects.filter(candidate => !candidate.archivedAt).map(candidate => ({ value: candidate.id, label: candidate.name })),
                ]} />
              <CreationSelect label="Visibility" value={state} summary={draft ? "Draft" : "Published issue"}
                disabled={busy || !canCreate} onChange={(next) => setState(next as "open" | "draft")}
                options={[{ value: "open", label: "Published issue" }, { value: "draft", label: "Draft" }]} />
              {selectedProject && !draft && <CreationSelect label="Project board lane" value={lane}
                summary={laneLabel} disabled={busy || !canCreate || !board}
                onChange={(next) => {
                  setLane(next);
                  rememberCreationSelection(preferenceKey, { lane: { projectId, value: next } });
                }} options={[{ value: "", label: "Not on project board" }, ...lanes]} />}
            </div>
            {selectedProject && !draft && !board && <div>
              {!boardError && <small className="muted" role="status">Loading project board lanes…</small>}
              {boardError && <>
                <ErrorNotice error={`Could not load project board lanes: ${boardError}`} />
                <Button type="button" variant="ghost" onClick={() => setBoardRetry((value) => value + 1)}>Retry project board lanes</Button>
                {awaitingRememberedLane && <Button type="button" variant="ghost" onClick={() => {
                  setLane("");
                  rememberCreationSelection(preferenceKey, { lane: { projectId, value: "" } });
                }}>Create without board placement</Button>}
              </>}
            </div>}
            <div ref={editorFields} className="create-issue-editor">
              {initialBody && <p className="muted">Add a meaningful title and description above the dependency list. Selected issues will remain unchanged.</p>}
              <RichEditor
                // A fresh editor clears undo history, attachments and preview/source mode,
                // and autofocuses the next draft, not just its Markdown value.
                key={created?.id || "first-draft"}
                value={body}
                onChange={setBody}
                mentionUsers={users}
                existingTags={[...new Set([...catalog, ...createdTags])]}
                ariaLabel="Issue"
                autoGrowSource={mobile && !standalone}
                autoFocus
                placeholder="What needs to happen? Just start writing…"
              />
            </div>
          </fieldset>
        </div>
        {/* A zero-height anchor floats the toast above the actual footer, inside the focus trap. */}
        <ToastViewport inline message={created && showNotice ? `Issue !${created.number} created. Ready for another.` : ""}
          onDismiss={dismissNotice} paused={busy}>
          {created && <div className="issue-created-actions">{standalone
            ? <a href={issuePath(created)} target="_blank" rel="noopener noreferrer">View issue</a>
            : <Link to={issuePath(created)} onClick={viewIssue}
              aria-disabled={busy || undefined} tabIndex={busy ? -1 : undefined}>View issue</Link>}</div>}
        </ToastViewport>
        <div className="create-issue-footer">
          {placementNotice}
          <ErrorNotice error={error} />
          <div className="form-actions">
            {!standalone && <Button
              type="button"
              variant="secondary"
              onClick={close}
              disabled={busy}
            >
              {created ? "Done" : "Cancel"}
            </Button>}
            <Button disabled={!canSubmit || busy || awaitingRememberedLane || !body.trim() || !selectedProject && !canCreateUnassigned} title={createIssueTooltip()} aria-keyshortcuts={CREATE_ISSUE_KEYS}>
              {busy ? "Creating…" : draft ? "Save draft" : "Create issue"}
            </Button>
          </div>
        </div>
      </form>
    </>;
  return standalone ? <main className="standalone-create">{content}</main> : (
    <Modal className="create-issue-dialog" style={viewportStyle} title="Create issue" open
      onOpenChange={(open) => !open && !submitting.current && close()}
      onOpenAutoFocus={(event) => event.preventDefault()}
      onCloseAutoFocus={onClosed ? (event) => { event.preventDefault(); onClosed(); } : undefined}>{content}</Modal>
  );
}

/** The detail view's compact placement design, with local-only creation choices. */
function CreationSelect({ label, value, summary, disabled, onChange, options }: {
  label: string;
  value: string;
  summary: string;
  disabled: boolean;
  onChange: (value: string) => void;
  options: SelectOption[];
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  return <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button type="button" className="issue-placement-trigger" aria-label={`Change ${label.toLowerCase()}`} title={summary} disabled={disabled}>
        <span>{summary}</span><ChevronDown size={12} aria-hidden="true" />
      </button>
    </Popover.Trigger>
    <Popover.Portal><Popover.Content className="issue-placement-popover create-issue-select-popover" align="start" sideOffset={6} collisionPadding={12} aria-label={`Choose ${label.toLowerCase()}`}>
      <SearchableSelect label={label} value={value} options={options} disabled={disabled} onChange={(next) => {
        onChange(next);
        setOpen(false);
      }} />
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
