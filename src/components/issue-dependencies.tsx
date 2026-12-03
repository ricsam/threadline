import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { GitBranch, GitBranchPlus, ListTree } from "lucide-react";
import type { Issue, IssueRelationship } from "../../shared/types";
import type { IssueDependencies } from "../../shared/issue-dependencies";
import { api, message } from "../lib/api";
import { workspacePath } from "../lib/workspace";
import { BulkDependencyDialog, type DependencyAction } from "./bulk-dependency-dialog";
import { Button, ErrorNotice } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";
import { IssueRelationshipList, type RelationshipActionsProps } from "./issue-relationship-list";
import "./issue-dependencies.css";

/** `!1`, `!1 and !2`, `!1, !2 and !3`. */
function listNumbers(issues: readonly Pick<Issue, "number">[]) {
  const numbers = issues.map(issue => `!${issue.number}`);
  return numbers.length > 1 ? `${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}` : numbers[0] ?? "";
}

/** Relationships are derived from saved Markdown, never independently edited. */
export function IssueDependenciesSection({ issue, disabled, readOnly, revision, canNavigate, onRefresh, onIssuesChanged, onDependentAdded, onBoardChanged, onBusyChange, canEditDependencies }: RelationshipActionsProps & {
  issue: Issue;
  disabled: boolean;
  /** This issue's body cannot be saved, so it cannot gain dependencies itself. */
  readOnly: boolean;
  revision: number;
  canNavigate: () => boolean;
  onRefresh?: () => void;
  /** Make dependency of… saves only the chosen issue, but this issue can inherit
   * its deadline. Defaults to onIssuesChanged. */
  onDependentAdded?: (issues: Issue[]) => void;
}) {
  const [relationships, setRelationships] = useState<IssueDependencies | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<DependencyAction | null>(null);
  const notify = useNotification();
  const dialogBusyChanged = useCallback((busy: boolean) => onBusyChange?.("Dependency actions", busy), [onBusyChange]);
  const triggers = useRef<Record<DependencyAction, HTMLButtonElement | null>>({ dependencies: null, parent: null });
  // A trigger that was disabled (saving, reloading) when its dialog closed.
  const pendingFocus = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const button = pendingFocus.current;
    if (!button || button.disabled) return;
    pendingFocus.current = null;
    // Never take focus from wherever the user went meanwhile.
    if (button.isConnected && (!document.activeElement || document.activeElement === document.body)) button.focus({ preventScroll: true });
  });
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await api<IssueDependencies>(`/api/issues/${issue.id}/dependencies`, { signal: controller.signal });
      if (!controller.signal.aborted) setRelationships(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(message(cause));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [issue.id]);
  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load, revision, issue.projectId, issue.state]);
  const dependencies = relationships?.dependencies ?? [];
  const dependents = relationships?.dependents ?? [];
  const closed = dependencies.filter((item) => item.state === "closed").length;
  // Refreshes after a save keep the buttons usable, and focused, while the lists reload.
  const actionsDisabled = disabled || loading && !relationships;

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!canNavigate()) event.preventDefault();
  }
  function open(mode: DependencyAction) {
    if (actionsDisabled || dialog) return;
    // Adding prerequisites saves this issue's body, so it must not replace pending edits.
    // Make dependency of… saves only the chosen issue and keeps them.
    if (mode === "dependencies" && (readOnly || canEditDependencies && !canEditDependencies())) return;
    setDialog(mode);
  }
  function restoreFocus(event: Event, mode: DependencyAction) {
    event.preventDefault();
    const button = triggers.current[mode];
    if (!button?.isConnected) return;
    if (button.disabled) pendingFocus.current = button;
    else button.focus({ preventScroll: true });
  }
  function saved(mode: DependencyAction, updated: Issue[], chosen: Issue[]) {
    if (mode === "dependencies") {
      onIssuesChanged?.(updated);
      notify(`!${issue.number} now depends on ${listNumbers(chosen)}.`);
    } else {
      (onDependentAdded ?? onIssuesChanged)?.(updated);
      notify(`${listNumbers(chosen)} now depends on !${issue.number}.`);
    }
  }
  function list(items: IssueRelationship[], label: string) {
    return <IssueRelationshipList key={label} items={items} label={label} workspaceSlug={issue.workspaceSlug}
      disabled={disabled || loading || !!error} canEditDependencies={canEditDependencies} canNavigate={canNavigate} onBusyChange={onBusyChange} onBoardChanged={onBoardChanged}
      onIssuesChanged={updated => {
        const patch = (rows: IssueRelationship[]) => rows.map(row => {
          const change = updated.find(item => item.id === row.id);
          return change ? { ...row, title: change.title, state: change.state, access: change.access, projectId: change.projectId } : row;
        });
        setRelationships(current => current && { dependencies: patch(current.dependencies), dependents: patch(current.dependents) });
        onIssuesChanged?.(updated);
      }} />;
  }
  return <section className="issue-dependencies" aria-label="Issue dependencies" aria-busy={loading}>
    <div className="dependencies-heading">
      <h2><GitBranch size={14} strokeWidth={1.85} aria-hidden="true" /> Depends on {dependencies.length > 0 && <span className="count">{dependencies.length}</span>}</h2>
      <div className="dependencies-actions">
        {!readOnly && <Button ref={button => { triggers.current.dependencies = button; }} type="button" variant="ghost" disabled={actionsDisabled}
          onClick={() => open("dependencies")}><GitBranchPlus size={13} aria-hidden="true" /> Add…</Button>}
        <Button type="button" variant="ghost" disabled={disabled || loading} onClick={() => { void load(); onRefresh?.(); }}>Refresh</Button>
      </div>
    </div>
    <ErrorNotice error={error ? `Could not load dependencies: ${error}` : ""} />
    {loading && <p className="muted relations-empty-note" role="status">Loading dependencies…</p>}
    {dependencies.length > 0 && <>
      <div className="dependencies-progress"><progress aria-label="Dependency completion" max={dependencies.length} value={closed} /><span>{closed} of {dependencies.length} closed</span></div>
      {list(dependencies, "Depends on")}
    </>}
    {!loading && relationships && !dependencies.length && <p className="muted relations-empty-note">None</p>}
    <div className="dependencies-heading">
      <h2>Blocks {dependents.length > 0 && <span className="count">{dependents.length}</span>}</h2>
      <Button ref={button => { triggers.current.parent = button; }} type="button" variant="ghost" disabled={actionsDisabled}
        onClick={() => open("parent")}><ListTree size={13} aria-hidden="true" /> Make dependency of…</Button>
    </div>
    {dependents.length > 0 && list(dependents, "Blocks")}
    {!loading && relationships && !dependents.length && <p className="muted relations-empty-note">None</p>}
    <div className="dependencies-footer">
      <Link className="dependencies-canvas-link" to={workspacePath(issue.workspaceSlug, "/views")} onClick={navigate}>Explore in canvas view →</Link>
      <details className="dependencies-help-disclosure">
        <summary>Markdown syntax</summary>
        <p className="dependencies-note muted">{readOnly
          ? <>Use <strong>Make dependency of…</strong> to add this issue to the dependencies of an issue you can edit; the reference is saved in that issue’s body.</>
          : <>Use <strong>Add…</strong> to choose prerequisites for this issue, or <strong>Make dependency of…</strong> to add it to another issue’s dependencies. Either way, the reference is saved in the body of the issue that gains the dependency.</>}
          {" "}You can also add <code>Depends on !123, !124</code> or <code>Depends on !123 and !124</code> to the issue body or a comment, or use a list under <code>Depends on:</code>. <code>Dependencies</code>, <code>Child-Issues</code>, <code>Blocked by</code> and <code>Blockers</code> also work. All aliases can appear within a sentence, such as <code>This change depends on !123</code>; the colon is optional. Edit or remove the directive to change the link; references in other comments still apply. Only accessible published issues in this workspace are shown. Closing an issue never closes its dependencies.</p>
      </details>
    </div>
    {dialog && <BulkDependencyDialog issues={[issue]} mode={dialog} onBusyChange={dialogBusyChanged}
      existingIds={(dialog === "dependencies" ? dependencies : dependents).map(item => item.id)}
      onSaved={(updated, chosen) => saved(dialog, updated, chosen)} onClose={() => setDialog(null)}
      onCloseAutoFocus={event => restoreFocus(event, dialog)} />}
  </section>;
}
