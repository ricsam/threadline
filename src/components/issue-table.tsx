import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { BoardSettings, Issue, Project, User } from "../../shared/types";
import { nextIssueSort, type IssueColumn, type IssueTableState } from "../lib/issue-table";
import { Avatar, AvatarStack } from "./ui/avatar";
import { Button } from "./ui/primitives";
import type { DependencyAction } from "./bulk-dependency-dialog";
import { IssueSelectionActions } from "./issue-selection-actions";
import { useNotification } from "./ui/snackbar";
import { ExternalLinks } from "./plugin-issue";
import { IssueStateBadge } from "./lifecycle";
import { IssueStateIcon, issueStateKind } from "./issue-state-icon";
import { SendToBoardDialog } from "./send-to-board-dialog";
import type { BoardLaneOption, IssueBoardLane } from "../lib/issue-board-lanes";
import { useWorkspace, issuePath, projectPath } from "../lib/workspace";
import { issueTableColumns } from "../lib/issue-table-columns";
import { IssueColumnConfig } from "./issue-column-config";
import { useIssueTableDisplay, type IssueTableDisplayState } from "../lib/use-issue-table-display";
import { CollectionDisplayMenu } from "./collection-display-menu";
import { FilterBuilder, type FilterFieldDefinition } from "./filter-builder";
import { FilterTag } from "./filter-tag";
import { tagFilterId, tagFilterModes, toggleTagFilter, type TagFilterMode } from "../lib/tag-filters";
import { DeadlineBadge } from "./deadline-badge";
import { IssueVote } from "./issue-vote";
import { effectiveDeadlineAt, formatDeadlineDateTime } from "../lib/deadline-time";
import { useIssueClipboard } from "../lib/use-issue-clipboard";
import { issueDeletionBlocker } from "../lib/issue-deletion";
import "./issue-table.css";

/** What keeps its own tap on a phone card while selecting: its select box, its buttons, its links beside the
 * title, menus and the rank. Tag chips are not among them: they select the card like the rest of it. */
const MOBILE_CARD_CONTROLS = "input, button:not(.tag-filter), a:not(.issue-mobile-title-link), [popover], [role='menu'], .issue-vote";

export function issueTableFilterFields({
  allIssues,
  users,
  projects,
  laneOptions,
}: {
  allIssues: Issue[];
  users: User[];
  projects?: Project[];
  laneOptions: BoardLaneOption[];
}): FilterFieldDefinition[] {
  const labels = [...new Set(allIssues.flatMap((issue) => issue.labels))].sort((a, b) => a.localeCompare(b));
  return [
    { key: "state", label: "State", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "draft", label: "Draft" }] },
    { key: "lane", label: "Project board lane", valueLabel: "Filter by project board lane", options: [{ value: "none", label: "Not on project board" }, ...laneOptions] },
    { key: "title", label: "Issue", kind: "text", valueLabel: "Filter by issue" },
    { key: "number", label: "Number", kind: "number", valueLabel: "Filter by number" },
    { key: "labels", label: "Tags", valueLabel: "Filter by tag", options: [{ value: "none", label: "No tags" }, ...labels.map((label) => ({ value: `label:${label}`, label }))] },
    { key: "tagged", label: "Tagged users", valueLabel: "Filter by tagged user", options: [{ value: "none", label: "No tagged users" }, ...users.map((user) => ({ value: user.id, label: `${user.name} (${user.email})` }))] },
    { key: "creator", label: "Creator", valueLabel: "Filter by creator", options: [{ value: "unknown", label: "Unknown user" }, ...users.map((user) => ({ value: `user:${user.id}`, label: `${user.name} (${user.email})` }))] },
    { key: "created", label: "Created", kind: "date", fromLabel: "Created on or after", toLabel: "Created on or before" },
    ...(projects ? [{ key: "project" as const, label: "Project", valueLabel: "Filter by project", options: [{ value: "none", label: "No project" }, ...projects.map((project) => ({ value: project.id, label: `${project.name}${project.archivedAt ? " (archived)" : ""}` }))] }] : []),
  ];
}

function MobileStatusIcon({ issue }: { issue: Issue }) {
  return <IssueStateIcon kind={issueStateKind(issue.state, issue.closeReason)} className="mobile-status-icon"
    label={issue.state === "draft" ? "Draft" : issue.state === "closed" ? "Closed" : "Open"} />;
}

export function IssueTable({
  issues,
  allIssues,
  users,
  projects,
  boardLanes,
  laneOptions,
  state,
  onChange,
  selectedId,
  controls,
  onOpen,
  onNavigate,
  paginationKey,
  preferenceScope,
  columnPreferenceScope,
  filtersReadOnly = false,
  readOnly = false,
  onChangeIssueState,
  onDeleteIssues,
  onTagIssues,
  onLabelIssues,
  onBoardChanged,
  onCreateParent,
  onDependencies,
  display: externalDisplay,
  displayTriggerRef,
  selectPageRef,
  inDialog = false,
  mobileSelectMode = false,
  onExitMobileSelectMode,
}: {
  issues: Issue[];
  allIssues: Issue[];
  users: User[];
  projects?: Project[];
  state: IssueTableState;
  boardLanes: ReadonlyMap<string, IssueBoardLane>;
  laneOptions: BoardLaneOption[];
  onChange: (state: IssueTableState) => void;
  selectedId: string | null;
  controls?: string;
  onOpen: (event: MouseEvent<HTMLAnchorElement>, issue: Issue) => void;
  onNavigate: (issue: Issue, opener: HTMLAnchorElement) => boolean;
  onCreateParent?: (issues: Issue[]) => void;
  onDependencies?: (ids: string[], mode: DependencyAction) => void;
  onTagIssues: (ids: string[]) => void;
  onLabelIssues: (ids: string[]) => void;
  onBoardChanged: (projectId: string, board: BoardSettings) => void;
  paginationKey: string;
  preferenceScope: string;
  readOnly?: boolean;
  /** Saved-view configuration ACL, independent of issue mutation permissions. */
  filtersReadOnly?: boolean;
  /** Saved tables isolate browser column preferences from other issue lists. */
  columnPreferenceScope?: string;
  onChangeIssueState: (ids: string[], state: "open" | "closed") => Promise<{ updatedIds: string[]; error?: string }>;
  /** Opens the permanent deletion confirmation for the selected issues. */
  onDeleteIssues?: (ids: string[]) => void;
  /** Controlled display state (columns + pageSize) owned by Bar 1 Display menu. */
  display?: IssueTableDisplayState;
  displayTriggerRef?: RefObject<HTMLButtonElement | null>;
  /** Populated so Bar 1 Display ▾ -> "Select all on this page" triggers selection. */
  selectPageRef?: RefObject<(() => void) | null>;
  /** Self-contained modal presentation (e.g., Unassigned issues dialog). */
  inDialog?: boolean;
  mobileSelectMode?: boolean;
  onExitMobileSelectMode?: () => void;
}) {
  const { user, workspace, projects: workspaceProjects } = useWorkspace();
  const includeProject = !!projects;
  const internalDisplay = useIssueTableDisplay({
    userId: user.id,
    preferenceScope,
    includeProject,
    columnPreferenceScope,
  });
  const display = externalDisplay ?? internalDisplay;
  const { columnPreferences, saveColumns, configuringColumns, setConfiguringColumns, pageSize, setPageSize } = display;
  const fallbackDisplayTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocusTarget = displayTriggerRef ?? fallbackDisplayTrigger;
  const closeColumnConfig = () => setConfiguringColumns(false);

  const resetKey = JSON.stringify([preferenceScope, pageSize, paginationKey, state]);
  const [paging, setPaging] = useState({ key: resetKey, page: 0 });
  const pageCount = Math.max(1, Math.ceil(issues.length / pageSize));
  const page = paging.key === resetKey ? Math.min(paging.page, pageCount - 1) : 0;
  useEffect(() => { setPaging({ key: resetKey, page }); }, [resetKey, page]);

  const [selection, setSelection] = useState<string[]>([]);
  const [sending, setSending] = useState<Issue[] | null>(null);
  const archivedProjects = new Set(projects?.filter((project) => project.archivedAt).map((project) => project.id));
  const writable = new Set(readOnly ? [] : issues.filter((issue) => issue.access === "full" && (!issue.projectId || !archivedProjects.has(issue.projectId))).map((issue) => issue.id));
  // Selection is also used for copying; it does not grant mutation permissions.
  const eligible = new Set(issues.map((issue) => issue.id));
  const selected = selection.filter((id) => eligible.has(id));
  const selectedOpen = selected.filter((id) => writable.has(id) && issues.some((issue) => issue.id === id && issue.state === "open"));
  const selectedClosed = selected.filter((id) => writable.has(id) && issues.some((issue) => issue.id === id && issue.state === "closed"));
  const selectedIssues = issues.filter((issue) => selected.includes(issue.id));
  // Deleting is for workspace owners and administrators, and authors of drafts:
  // others never see the action. All selected issues must be deletable.
  const offerDeletion = !!onDeleteIssues && (!!workspace?.canManage || selectedIssues.every((issue) => issue.state === "draft"));
  const deleteBlocker = selectedIssues.map((issue) => issueDeletionBlocker(issue, user, workspace, workspaceProjects)).find(Boolean) ?? null;
  const collection = useRef<HTMLElement>(null);
  const scrollRegion = useRef<HTMLDivElement>(null);
  const clipboard = useIssueClipboard(collection, selectedIssues, boardLanes);
  const eligibleKey = JSON.stringify([...eligible].sort());
  useEffect(() => { setSelection((ids) => ids.filter((id) => eligible.has(id))); }, [eligibleKey]);
  const [pendingState, setPendingState] = useState<"open" | "closed" | null>(null);
  const pending = pendingState !== null;
  const inFlight = useRef(false);
  const notify = useNotification();
  const rows = issues.slice(page * pageSize, (page + 1) * pageSize);
  const pageIds = rows.filter((issue) => eligible.has(issue.id)).map((issue) => issue.id);
  const checkedCount = pageIds.filter((id) => selected.includes(id)).length;
  const headerCheckbox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (headerCheckbox.current) headerCheckbox.current.indeterminate = checkedCount > 0 && checkedCount < pageIds.length; }, [checkedCount, pageIds.length]);

  const selectAllOnPage = () => {
    if (pending || !pageIds.length) return;
    range.current = null;
    setSelection((current) => [...new Set([...current, ...pageIds])]);
  };
  if (selectPageRef) {
    selectPageRef.current = selectAllOnPage;
  }

  const changeSelectedState = async (nextState: "open" | "closed") => {
    const ids = [...(nextState === "closed" ? selectedOpen : selectedClosed)];
    if (inFlight.current || readOnly || !ids.length) return;
    inFlight.current = true; setPendingState(nextState);
    const action = nextState === "closed" ? "close" : "reopen";
    const outcome = nextState === "closed" ? "closed" : "reopened";
    try {
      const result = await onChangeIssueState(ids, nextState);
      const updated = new Set(result.updatedIds.filter((id) => ids.includes(id)));
      setSelection((current) => current.filter((id) => !updated.has(id)));
      notify(result.error ? `${updated.size} of ${ids.length} issues ${outcome}. ${result.error}` : updated.size ? `${updated.size} ${updated.size === 1 ? "issue" : "issues"} ${outcome}.${updated.size < ids.length ? ` ${ids.length - updated.size} not ${outcome}.` : ""}` : `No issues ${outcome}.`, result.error ? "error" : "success");
    } catch (error) { notify(`Could not ${action} issues. ${error instanceof Error ? error.message : "Please try again."}`, "error"); }
    finally { inFlight.current = false; setPendingState(null); }
  };

  const links = useRef(new Map<string, HTMLAnchorElement>());
  const activeId = useRef<string | null>(null);
  const focusAfterPage = useRef<string | null>(null);
  const range = useRef<{ key: string; anchor: string; base: string[] } | null>(null);
  const orderKey = JSON.stringify([resetKey, issues.map((issue) => issue.id)]);
  const selectRange = (id: string, fallback: string = id) => {
    if (pending || inFlight.current) return;
    if (!range.current || range.current.key !== orderKey) range.current = { key: orderKey, anchor: fallback, base: [...selected] };
    const anchor = issues.findIndex((issue) => issue.id === range.current!.anchor);
    const end = issues.findIndex((issue) => issue.id === id);
    if (anchor < 0 || end < 0) return;
    const ids = issues.slice(Math.min(anchor, end), Math.max(anchor, end) + 1).filter((issue) => eligible.has(issue.id)).map((issue) => issue.id);
    setSelection([...new Set([...range.current.base, ...ids])]);
  };
  useEffect(() => {
    const id = focusAfterPage.current;
    if (id && links.current.has(id)) { links.current.get(id)!.focus(); focusAfterPage.current = null; }
  }, [page, orderKey]);
  const keyboardNavigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown" || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    const row = target.closest("tbody tr");
    if (target !== event.currentTarget && !target.closest("a.issue-link") && !(row && target.matches('input[type="checkbox"]'))) return;
    if (pending || inFlight.current || event.shiftKey && !eligible.size || !issues.length) return;
    const sourceId = row?.querySelector<HTMLAnchorElement>("a.issue-link")?.dataset.issueId || [activeId.current, selectedId].find((id) => rows.some((issue) => issue.id === id));
    const index = issues.findIndex((issue) => issue.id === sourceId);
    const next = index < 0 ? page * pageSize : Math.max(0, Math.min(issues.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
    event.preventDefault();
    if (next === index) return;
    const issue = issues[next];
    const opener = links.current.get(issue.id) || (sourceId ? links.current.get(sourceId) : undefined) || links.current.get(rows[0]?.id);
    if (!opener) return;
    if (event.shiftKey) selectRange(issue.id, sourceId || issue.id);
    else {
      if (!onNavigate(issue, opener)) return;
      range.current = { key: orderKey, anchor: issue.id, base: [...selected] };
    }
    activeId.current = issue.id;
    const nextPage = Math.floor(next / pageSize);
    if (nextPage !== page) { focusAfterPage.current = issue.id; setPaging({ key: resetKey, page: nextPage }); }
    else links.current.get(issue.id)?.focus();
  };

  const patch = (value: Partial<IssueTableState>) => onChange({ ...state, ...value });
  const tagModes = tagFilterModes(state.filters);
  const toggleTag = (tag: string, mode: TagFilterMode, button: HTMLElement) => {
    if (filtersReadOnly) return;
    const keyboard = button.matches(":focus-visible");
    const filters = toggleTagFilter(state.filters, tag, mode);
    patch({ filters });
    const id = tagFilterId(filters, tag);
    requestAnimationFrame(() => {
      if (!keyboard || button.isConnected || document.activeElement !== document.body) return;
      (id && collection.current?.querySelector<HTMLElement>(`[data-filter-id="${CSS.escape(id)}"]`) || scrollRegion.current)?.focus({ preventScroll: true });
    });
  };
  const empty = (label: string) => <span className="muted empty-cell" aria-label={label}>—</span>;
  // A person on one line. A long name is cut short, so the title carries it in full, with the email.
  const person = (member: User | undefined) => <span className={`issue-person${member ? "" : " muted"}`} title={member ? `${member.name} (${member.email})` : undefined}>
    <Avatar name={member?.name} id={member?.id ?? null} size="small" /><span>{member?.name || "Unknown user"}</span>
  </span>;
  const visibleColumns = columnPreferences.filter(({ visible }) => visible).map(({ key }) => issueTableColumns.find((column) => column.key === key)!);
  const cellContent = (issue: Issue, key: IssueColumn) => {
    switch (key) {
      case "timeLeft":
      case "deadline": {
        const at = effectiveDeadlineAt(issue);
        if (!at) return empty("No deadline");
        return key === "timeLeft" ? <DeadlineBadge at={at} /> : <time dateTime={at} title={formatDeadlineDateTime(at)}>{formatDeadlineDateTime(at)}</time>;
      }
      case "number": return <>!{issue.number}</>;
      case "rank": return <IssueVote issue={issue} />;
      case "state": return <IssueStateBadge state={issue.state} closeReason={issue.closeReason} />;
      case "title": return <><Link ref={(node) => { if (node) links.current.set(issue.id, node); else links.current.delete(issue.id); }} data-issue-id={issue.id} data-issue-hover-card="off" className="issue-link" to={issuePath(issue)} onClick={(event) => { if (!event.altKey && !event.ctrlKey && !event.metaKey && event.button === 0) { activeId.current = issue.id; range.current = { key: orderKey, anchor: issue.id, base: [...selected] }; } onOpen(event, issue); }} aria-current={selectedId === issue.id ? "true" : undefined} aria-controls={controls} aria-label={`!${issue.number} ${issue.title}`}><strong>{issue.title}</strong></Link><ExternalLinks issue={issue} compact onLinksChange={clipboard.onExternalLinksChange} /></>;
      case "project": {
        const project = projects?.find((candidate) => candidate.id === issue.projectId);
        return issue.projectId ? project ? <Link to={projectPath(project)}>{project.name}{project.archivedAt && <small className="muted"> (archived)</small>}</Link> : "Unknown project" : <span className="muted">No project</span>;
      }
      case "lane": {
        const lane = boardLanes.get(issue.id);
        return lane ? <span className="tag" title={`${lane.label}${lane.hidden ? " (hidden lane)" : ""}`}>{lane.label}{lane.hidden && <span className="muted"> (hidden)</span>}</span> : <span className="muted">Not on project board</span>;
      }
      case "labels": return <div className="issue-meta">{issue.labels.length ? issue.labels.map((label) => <FilterTag key={label} tag={label} mode={tagModes.get(label)}
        onToggle={filtersReadOnly ? undefined : (mode, button) => toggleTag(label, mode, button)} />) : empty("No tags")}</div>;
      case "tagged": {
        // One person by name; several as the same stack the board cards show, so every row keeps one height.
        const tagged = issue.taggedUserIds.map((id) => ({ id, name: users.find((candidate) => candidate.id === id)?.name ?? "" }));
        if (!tagged.length) return empty("No tagged users");
        return tagged.length === 1
          ? person(users.find((candidate) => candidate.id === tagged[0].id))
          : <AvatarStack people={tagged} label="Tagged" max={4} />;
      }
      case "creator": return person(users.find((member) => member.id === issue.authorId));
      case "created": return <time dateTime={issue.createdAt} title={new Date(issue.createdAt).toLocaleString()}>{new Date(issue.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</time>;
    }
  };
  const cellClasses: Partial<Record<IssueColumn, string>> = { number: "issue-number", rank: "issue-rank", project: "issue-project", lane: "issue-board-lane", creator: "issue-creator" };
  const fields = issueTableFilterFields({ allIssues, users, projects, laneOptions });
  const showMobileCheckboxes = mobileSelectMode || selected.length > 0;

  return <section ref={collection} className={`issue-table-section${inDialog ? " is-in-dialog" : ""}`} aria-label="Issue list">
    <section className={`table-filters workspace-subbar${inDialog ? " is-dialog-subbar" : ""}`} aria-label="Table filters">
      <FilterBuilder
        fields={fields}
        value={state.filters}
        disabled={filtersReadOnly}
        onChange={(filters) => { if (!filtersReadOnly) patch({ filters }); }}
        actions={<>
          <p className="issue-table-count muted">{issues.length} of {allIssues.length}</p>
          {inDialog && (
            <CollectionDisplayMenu
              mode="table"
              triggerRef={fallbackDisplayTrigger}
              hasIndicator={display.hasCustomColumns}
              summaryText={`${issues.length} of ${allIssues.length} issues`}
              table={{
                visibleColumnCount: display.visibleColumnCount,
                totalColumnCount: display.totalColumnCount,
                onConfigureColumns: () => setConfiguringColumns(true),
                pageSize,
                onPageSizeChange: (size) => { setPageSize(size); setPaging({ key: resetKey, page: 0 }); },
                onSelectAllPage: selectAllOnPage,
                selectAllPageDisabled: pending || !pageIds.length,
              }}
            />
          )}
        </>}
      />
    </section>

    {/* Kept for the whole select mode, so selecting the first card or clearing the last never moves the list. */}
    {mobileSelectMode && (
      <div className="mobile-select-bar" role="status">
        <span>{selected.length ? `${selected.length} selected` : "Tap issues to select"}</span>
        <div className="mobile-select-bar-actions">
          <Button type="button" variant="ghost" disabled={pending || !pageIds.length} onClick={selectAllOnPage}>
            Select all
          </Button>
          {onExitMobileSelectMode && (
            <Button type="button" variant="secondary" onClick={onExitMobileSelectMode}>Done</Button>
          )}
        </div>
      </div>
    )}

    <IssueSelectionActions
      className="issue-table-actions"
      issues={selectedIssues}
      writableIds={writable}
      onCopy={() => void clipboard.copy()}
      busy={pending}
      closing={pendingState === "closed"}
      reopening={pendingState === "open"}
      readOnly={readOnly}
      onClose={() => void changeSelectedState("closed")}
      onReopen={() => void changeSelectedState("open")}
      onDelete={offerDeletion ? onDeleteIssues : undefined}
      deleteBlocker={deleteBlocker}
      onMention={onTagIssues}
      onTag={onLabelIssues}
      onDependencies={onDependencies}
      onSendToBoard={(ids) => setSending(issues.filter((issue) => ids.includes(issue.id)))}
      onCreateParent={onCreateParent ? () => onCreateParent(selectedIssues) : undefined}
      onClear={() => { setSelection([]); range.current = null; onExitMobileSelectMode?.(); }}
    />
    {clipboard.feedback}
    {configuringColumns && (
      <IssueColumnConfig
        columns={columnPreferences}
        includeProject={includeProject}
        onSave={saveColumns}
        onClose={closeColumnConfig}
        onRestoreFocus={() => restoreFocusTarget.current?.focus({ preventScroll: true })}
      />
    )}
    {sending && (
      <SendToBoardDialog
        issues={sending}
        onClose={() => setSending(null)}
        onPlaced={(projectId, board, issueIds) => {
          setSelection((current) => current.filter((id) => !issueIds.includes(id)));
          onBoardChanged(projectId, board);
        }}
      />
    )}

    <div ref={scrollRegion} className="issue-table-scroll" tabIndex={0} role="region" aria-label="Scrollable issues table" onKeyDown={keyboardNavigate}>
      <table className={`issue-table${projects ? " all-issues-table" : ""}`} style={{ minWidth: 42 + visibleColumns.reduce((width, column) => width + column.width, 0) }}>
        <caption className="sr-only">Issues. Use column headings to sort and the filter bar to filter. Upvote or downvote an issue with the arrows in its Rank column. Select a tag to filter by it, or hold Cmd or Ctrl to exclude it. Select issues to change their project board lanes, add dependencies or make them dependencies of a parent, add tags, mention teammates, close selected open issues, reopen selected closed issues or delete them permanently. Up and Down open adjacent issues. Hold Shift with arrows or click to select a range. Press Cmd+C or Ctrl+C to copy selected issues as Markdown.</caption>
        <colgroup><col className="selection-column" />{visibleColumns.map(({ key, className, width }) => <col key={key} className={className} style={{ width: key === "title" ? undefined : width }} />)}</colgroup>
        <thead><tr><th scope="col"><input ref={headerCheckbox} type="checkbox" aria-label="Select all issues on this page" checked={pageIds.length > 0 && checkedCount === pageIds.length} disabled={pending || !pageIds.length} onChange={(event) => { const checked = event.target.checked; range.current = null; setSelection((current) => checked ? [...new Set([...current, ...pageIds])] : current.filter((id) => !pageIds.includes(id))); }} /></th>
          {visibleColumns.map(({ key, label }) => <th key={key} scope="col" aria-sort={state.sort === key ? state.direction : "none"}><div className="issue-column-heading"><button type="button" className="column-sort" aria-label={`Sort by ${label.toLowerCase()}`} onClick={() => patch(nextIssueSort(state, key))}>{label}{state.sort !== key ? <ArrowUpDown size={13} /> : state.direction === "ascending" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}</button></div></th>)}
        </tr></thead>
        <tbody>{rows.map((issue) => <tr key={issue.id} onClickCapture={(event) => { if (!event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement).matches('input[type="checkbox"]') || (event.target as HTMLElement).closest("[role='menu']")) return; event.preventDefault(); event.stopPropagation(); selectRange(issue.id); activeId.current = issue.id; links.current.get(issue.id)?.focus(); }} className={`issue-row${selectedId === issue.id ? " is-selected" : ""}${selected.includes(issue.id) ? " is-bulk-selected" : ""}`}>
          <td><input type="checkbox" aria-label={`Select issue !${issue.number}`} checked={selected.includes(issue.id)} disabled={pending || !eligible.has(issue.id)} onChange={(event) => { if ((event.nativeEvent as globalThis.MouseEvent).shiftKey) { selectRange(issue.id); activeId.current = issue.id; links.current.get(issue.id)?.focus(); return; } const checked = event.target.checked; activeId.current = issue.id; range.current = { key: orderKey, anchor: issue.id, base: selected.filter((id) => id !== issue.id) }; setSelection((current) => checked ? [...new Set([...current, issue.id])] : current.filter((id) => id !== issue.id)); }} /></td>
          {visibleColumns.map(({ key }) => <td key={key} data-column={key} className={cellClasses[key]}>{cellContent(issue, key)}</td>)}
        </tr>)}{!issues.length && <tr><td colSpan={visibleColumns.length + 1} className="table-empty">{allIssues.length ? filtersReadOnly ? "No issues match this view’s saved filters." : "No matching issues. Adjust or clear your filters." : "No issues in this view."}</td></tr>}</tbody>
      </table>
    </div>

    {/* Phone rows: scannable cards at 767 px and below, without sideways scrolling */}
    <div className={`issue-mobile-list${showMobileCheckboxes ? " is-selecting" : ""}`} role="list" aria-label="Issues">
      {rows.map((issue) => {
        const lane = boardLanes.get(issue.id);
        const deadlineAt = effectiveDeadlineAt(issue);
        const project = projects?.find((candidate) => candidate.id === issue.projectId);
        const visibleLabels = issue.labels.filter((label, index) => index < 4 || tagModes.has(label));
        const hasLinks = (issue.externalLinks?.length ?? 0) > 0 || (issue.badges?.length ?? 0) > 0;
        const hasMeta = visibleLabels.length > 0 || !!deadlineAt || hasLinks;
        const isChecked = selected.includes(issue.id);
        return (
          <article
            key={issue.id}
            role="listitem"
            className={`issue-mobile-card${selectedId === issue.id ? " is-selected" : ""}${isChecked ? " is-bulk-selected" : ""}${issue.state === "closed" ? " is-closed" : ""}`}
            onClickCapture={(event) => {
              // While the select boxes show, a tap anywhere on the card selects it, as its box does, instead of
              // opening the issue. Its own controls keep their taps.
              if (!showMobileCheckboxes || event.button !== 0 || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
              if ((event.target as HTMLElement).closest(MOBILE_CARD_CONTROLS)) return;
              event.preventDefault();
              event.stopPropagation();
              if (!pending && eligible.has(issue.id)) {
                setSelection((current) => isChecked ? current.filter((id) => id !== issue.id) : [...new Set([...current, issue.id])]);
              }
            }}
          >
            <div className="issue-mobile-card-top">
              <div className="issue-mobile-card-id">
                {showMobileCheckboxes && (
                  <input
                    type="checkbox"
                    className="issue-mobile-checkbox"
                    aria-label={`Select issue !${issue.number}`}
                    checked={isChecked}
                    disabled={pending || !eligible.has(issue.id)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelection((current) => checked ? [...new Set([...current, issue.id])] : current.filter((id) => id !== issue.id));
                    }}
                  />
                )}
                <MobileStatusIcon issue={issue} />
                <span className="issue-number">!{issue.number}</span>
                {lane && (
                  <span className="tag issue-mobile-lane" title={lane.label}>
                    {lane.label}
                  </span>
                )}
                {project && (
                  <span className="issue-mobile-project" title={project.name}>
                    {project.name}
                  </span>
                )}
              </div>
              <IssueVote issue={issue} />
            </div>
            <Link
              data-issue-id={issue.id}
              data-issue-hover-card="off"
              className="issue-mobile-title-link"
              to={issuePath(issue)}
              onClick={(event) => onOpen(event, issue)}
            >
              <strong>{issue.title}</strong>
            </Link>
            {hasMeta && (
              <div className="issue-mobile-card-meta">
                {deadlineAt && <DeadlineBadge at={deadlineAt} />}
                {visibleLabels.map((label) => (
                  <FilterTag
                    key={label}
                    tag={label}
                    mode={tagModes.get(label)}
                    onToggle={filtersReadOnly ? undefined : (mode, button) => toggleTag(label, mode, button)}
                  />
                ))}
                <ExternalLinks issue={issue} compact />
              </div>
            )}
          </article>
        );
      })}
      {!issues.length && (
        <p className="issue-mobile-empty">
          {allIssues.length
            ? filtersReadOnly
              ? "No issues match this view’s saved filters."
              : "No matching issues. Adjust or clear your filters."
            : "No issues in this view."}
        </p>
      )}
    </div>

    <nav className="issue-pagination" aria-label="Issue list pagination">
      <span className="issue-pagination-range">
        {issues.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, issues.length)} of {issues.length}
      </span>
      <span className="issue-pagination-pages">Page {page + 1} of {pageCount}</span>
      <div className="issue-pagination-controls">
        <Button type="button" variant="ghost" aria-label="Previous page" disabled={page === 0} onClick={() => setPaging({ key: resetKey, page: page - 1 })}>Previous</Button>
        <Button type="button" variant="ghost" aria-label="Next page" disabled={page + 1 >= pageCount} onClick={() => setPaging({ key: resetKey, page: page + 1 })}>Next</Button>
      </div>
    </nav>
  </section>;
}
