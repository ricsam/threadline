import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import type { BoardSettings, Issue, IssueRelationship } from "../../shared/types";
import { canCreateIssues } from "../../shared/access";
import { api, message } from "../lib/api";
import { useProjectTags } from "../lib/issue-tags";
import { canCreateInWorkspace, useWorkspace, useWorkspaceDraftGuard, workspacePath } from "../lib/workspace";
import { IssueSelectionActions } from "./issue-selection-actions";
import { IssueStateBadge } from "./lifecycle";
import { IssueProjectLabel } from "./issue-project-label";
import { BulkDependencyDialog, type DependencyAction } from "./bulk-dependency-dialog";
import { BulkLabelDialog } from "./bulk-label-dialog";
import { BulkTagDialog } from "./bulk-tag-dialog";
import { SendToBoardDialog } from "./send-to-board-dialog";
import { CreateIssueDialog } from "./create-issue-dialog";
import { useNotification } from "./ui/snackbar";
import "./issue-relationship-list.css";

export interface RelationshipActionsProps {
  onIssuesChanged?: (issues: Issue[]) => void;
  canEditDependencies?: () => boolean;
  onBoardChanged?: (projectId: string, board: BoardSettings) => void;
  onBusyChange?: (list: string, busy: boolean) => void;
}
type Row = IssueRelationship & { duplicate?: boolean };
type Dialog = { kind: "labels" | "mentions" | "board" | "parent"; issues: Row[] };

/** Shared selection and action adapter for compact, saved relationship rows. */
export function IssueRelationshipList({ items, label, workspaceSlug, disabled, canNavigate, onIssuesChanged, onBoardChanged, onBusyChange, canEditDependencies }: RelationshipActionsProps & {
  items: Row[];
  label: string;
  workspaceSlug: string;
  disabled: boolean;
  canNavigate: () => boolean;
}) {
  const { users, projects, workspace, refresh } = useWorkspace();
  const notify = useNotification();
  const helpId = useId();
  const [selection, setSelection] = useState<string[]>([]);
  const [closing, setClosing] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dependencyDialog, setDependencyDialog] = useState<{ issues: Row[]; mode: DependencyAction } | null>(null);
  const dependencyBusyChanged = useCallback((busy: boolean) => onBusyChange?.(`${label}:dependencies`, busy), [label, onBusyChange]);
  const inFlight = useRef(false);
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const range = useRef<{ key: string; anchor: string; base: string[] } | null>(null);
  const canCreateParent = canCreateInWorkspace(workspace) || projects.some(project => !project.archivedAt && canCreateIssues(project.access));
  const writableIds = new Set(items.filter(item => item.access === "full" && !projects.some(project => project.id === item.projectId && project.archivedAt)).map(item => item.id));
  const eligible = items.filter(item => writableIds.has(item.id) || item.state !== "draft").map(item => item.id);
  const selected = items.filter(item => selection.includes(item.id) && eligible.includes(item.id));
  const orderKey = JSON.stringify([items.map(item => item.id), eligible]);
  const locked = disabled || closing || !!dialog || !!dependencyDialog;
  useEffect(() => {
    setSelection(current => current.filter(id => eligible.includes(id)));
    range.current = null;
  }, [orderKey]);
  useWorkspaceDraftGuard(false, closing);
  useEffect(() => {
    onBusyChange?.(label, closing);
    return () => onBusyChange?.(label, false);
  }, [closing, label, onBusyChange]);

  function selectRange(id: string, fallback = id) {
    if (locked || inFlight.current) return;
    if (!range.current || range.current.key !== orderKey) range.current = { key: orderKey, anchor: fallback, base: selected.map(item => item.id) };
    const start = items.findIndex(item => item.id === range.current!.anchor);
    const end = items.findIndex(item => item.id === id);
    if (start < 0 || end < 0) return;
    const ids = items.slice(Math.min(start, end), Math.max(start, end) + 1).filter(item => eligible.includes(item.id)).map(item => item.id);
    setSelection([...new Set([...range.current.base, ...ids])]);
  }
  function toggle(id: string, checked: boolean) {
    if (locked || inFlight.current) return;
    range.current = { key: orderKey, anchor: id, base: selected.filter(item => item.id !== id).map(item => item.id) };
    setSelection(current => checked ? [...new Set([...current, id])] : current.filter(value => value !== id));
  }
  function keyboard(event: KeyboardEvent<HTMLUListElement>) {
    if (locked || event.altKey || event.ctrlKey || event.metaKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    const target = event.target as HTMLElement;
    if (!target.matches('a.relationship-link, input[type="checkbox"]')) return;
    const source = target.closest<HTMLElement>("[data-issue-id]")?.dataset.issueId;
    const index = items.findIndex(item => item.id === source);
    if (index < 0) return;
    const next = items[Math.max(0, Math.min(items.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))];
    event.preventDefault();
    if (event.shiftKey) selectRange(next.id, source);
    else range.current = { key: orderKey, anchor: next.id, base: selected.map(item => item.id) };
    links.current.get(next.id)?.focus();
  }
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    // Modified links keep browser new-tab/window behavior; Shift is handled by the row.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (inFlight.current || !canNavigate()) event.preventDefault();
  }
  function open(kind: Dialog["kind"], ids: string[]) {
    if (locked || inFlight.current) return;
    const targets = selected.filter(item => ids.includes(item.id));
    if (!targets.length || kind !== "parent" && targets.some(item => !writableIds.has(item.id))) return;
    setDialog({ kind, issues: targets });
  }
  async function close(ids: string[]) {
    if (locked || inFlight.current) return;
    const targets = selected.filter(item => ids.includes(item.id) && writableIds.has(item.id) && item.state === "open");
    if (!targets.length) return;
    inFlight.current = true;
    setClosing(true);
    const updated: Issue[] = [];
    const failures: string[] = [];
    try {
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, targets.length) }, async () => {
        while (next < targets.length) {
          const target = targets[next++]!;
          try {
            const result = await api<{ issue: Issue }>(`/api/issues/${target.id}`, { method: "PATCH", body: JSON.stringify({ state: "closed" }) });
            updated.push(result.issue);
          } catch (cause) { failures.push(`!${target.number}: ${message(cause)}`); }
        }
      }));
      setSelection(current => current.filter(id => !updated.some(item => item.id === id)));
      if (updated.length) {
        onIssuesChanged?.(updated);
        try { await refresh(); }
        catch (cause) { failures.push(`Changes saved, but workspace counts could not refresh: ${message(cause)}`); }
      }
      notify(`${updated.length} of ${targets.length} issues closed.${failures.length ? ` ${failures.join("; ")}` : ""}`, failures.length ? "error" : "success");
    } finally {
      inFlight.current = false;
      setClosing(false);
    }
  }
  return <div className="issue-relationship-list">
    <label className="relationship-select-all"><input type="checkbox" aria-label={`Select all issues in ${label}`}
      checked={eligible.length > 0 && selected.length === eligible.length}
      ref={element => { if (element) element.indeterminate = selected.length > 0 && selected.length < eligible.length; }}
      disabled={locked || !eligible.length}
      onChange={event => { range.current = null; setSelection(event.target.checked ? eligible : []); }} />Select all</label>
    <IssueSelectionActions issues={selected} writableIds={writableIds} busy={locked} closing={closing}
      label={`Selected ${label} issue actions`} className="relationship-selection-actions"
      onClose={ids => void close(ids)} onMention={ids => open("mentions", ids)} onTag={ids => open("labels", ids)} onSendToBoard={ids => open("board", ids)}
      onDependencies={(ids, mode) => {
        if (locked || inFlight.current || canEditDependencies && !canEditDependencies()) return;
        setDependencyDialog({ issues: selected.filter(item => ids.includes(item.id)), mode });
      }}
      onCreateParent={canCreateParent ? () => open("parent", selected.map(item => item.id)) : undefined}
      onClear={() => { setSelection([]); range.current = null; }} />
    <p id={helpId} className="sr-only">Select issues with checkboxes. Hold Shift and click to select a range. Up and Down focus adjacent issues; Shift with arrows extends or shrinks the selection. Enter opens the focused issue.</p>
    <ul className="relationship-rows" aria-label={`${label} issues`} aria-describedby={helpId} onKeyDown={keyboard}>
      {items.map(item => <li key={item.id} data-issue-id={item.id} className={selected.some(row => row.id === item.id) ? "is-bulk-selected" : undefined}
        onClickCapture={event => {
          if (!event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.button !== 0 || (event.target as HTMLElement).matches('input[type="checkbox"]')) return;
          event.preventDefault(); event.stopPropagation(); selectRange(item.id); links.current.get(item.id)?.focus();
        }}>
        <input type="checkbox" aria-label={`Select issue !${item.number}`} checked={selected.some(row => row.id === item.id)} disabled={locked || !eligible.includes(item.id)}
          onChange={event => {
            if ((event.nativeEvent as globalThis.MouseEvent).shiftKey) selectRange(item.id);
            else toggle(item.id, event.target.checked);
          }} />
        <IssueStateBadge state={item.state} closeReason={item.duplicate ? "duplicate" : undefined} variant="icon" />
        <div className="relationship-source">
          <Link className="relationship-link" ref={node => { if (node) links.current.set(item.id, node); else links.current.delete(item.id); }}
            to={workspacePath(workspaceSlug, `/issues/${item.number}`)} onClick={navigate}>
            <span className="muted">!{item.number}</span> {item.title}
          </Link>
          <IssueProjectLabel issue={item} />
          {item.duplicate && <small className="muted">Closed as a duplicate of this issue</small>}
          {!writableIds.has(item.id) && <small className="muted">Read-only</small>}
        </div>
      </li>)}
    </ul>
    {dependencyDialog && <BulkDependencyDialog {...dependencyDialog} onBusyChange={dependencyBusyChanged}
      onSaved={updated => { onIssuesChanged?.(updated); notify("Dependencies updated."); }} onClose={() => setDependencyDialog(null)} />}
    {dialog?.kind === "labels" && <RelationshipLabelDialog issueIds={dialog.issues.map(item => item.id)}
      onSaved={updated => { onIssuesChanged?.(updated); notify(`Tags added to ${updated.length} issues.`); }} onClose={() => setDialog(null)} />}
    {dialog?.kind === "mentions" && <BulkTagDialog issueIds={dialog.issues.map(item => item.id)} users={users}
      onSaved={updated => { onIssuesChanged?.(updated); notify(`Mentions added to ${updated.length} issues.`); }} onClose={() => setDialog(null)} />}
    {dialog?.kind === "board" && <SendToBoardDialog issues={dialog.issues} onClose={() => setDialog(null)}
      onPlaced={(projectId, board, ids) => { setSelection(current => current.filter(id => !ids.includes(id))); onBoardChanged?.(projectId, board); }} />}
    {dialog?.kind === "parent" && <CreateIssueDialog initialBody={`*Depends on:*\n${dialog.issues.map(item => ` - !${item.number}`).join("\n")}`}
      onCreated={created => { onIssuesChanged?.([created]); void refresh().catch(cause => notify(`Issue created, but workspace counts could not refresh: ${message(cause)}`, "error")); }}
      onBoardChanged={onBoardChanged} onClose={() => setDialog(null)} canViewIssue={canNavigate} />}
  </div>;
}

/** Fetch optional suggestions only while the tag dialog is open. */
function RelationshipLabelDialog(props: Omit<Parameters<typeof BulkLabelDialog>[0], "existingLabels">) {
  const labels = useProjectTags(undefined);
  return <BulkLabelDialog {...props} existingLabels={labels} />;
}
