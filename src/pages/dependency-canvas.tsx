import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { CircleCheck, CircleDot, EyeOff, GitBranchPlus, ListTree, Waypoints } from "lucide-react";
import { Background, BaseEdge, Controls, Handle, MarkerType, Position, ReactFlow, SelectionMode, applyNodeChanges, getBezierPath, useConnection, useStore, type Connection, type Edge, type EdgeProps, type Node, type NodeProps, type ReactFlowInstance } from "@xyflow/react";
import type { ViewSummary } from "../../shared/views";
import { ViewActionsMenu, ViewVisibility } from "../components/view-actions";
import type { BoardSettings, DeletedIssue, Issue } from "../../shared/types";
import { canCreateIssues } from "../../shared/access";
import { api, message } from "../lib/api";
import { useTheme } from "../lib/theme";
import { autoOrganizeCanvas, canvasFlow, placeNewCanvasNodes, canvasPositions, type CanvasNodeSize, type CanvasResponse, type CanvasState } from "../lib/dependency-canvas";
import { sameCanvasDraft } from "../lib/canvas-draft";
import { addCanvasRoots, removeCanvasIssues } from "../../shared/canvas-membership";
import { CANVAS_SIDES, canvasCardSides, changeCanvasSides, type CanvasCardSides, type CanvasSide, type CanvasSideChanges } from "../../shared/canvas-sides";
import { arrowSides, closestSide, sidesWithRole } from "../lib/canvas-sides";
import { canCreateInWorkspace, issuePath, workspacePath, useWorkspace, useWorkspaceDraftGuard } from "../lib/workspace";
import { confirmUnsavedChanges } from "../lib/unsaved-changes";
import { useIssuePreview } from "../lib/use-issue-preview";
import { issueTags } from "../lib/issue-tags";
import { IssueCollectionDetails } from "../components/issue-collection-details";
import { IssueSelectionActions } from "../components/issue-selection-actions";
import { BulkDependencyDialog, type DependencyAction } from "../components/bulk-dependency-dialog";
import { BulkLabelDialog } from "../components/bulk-label-dialog";
import { BulkTagDialog } from "../components/bulk-tag-dialog";
import { SendToBoardDialog } from "../components/send-to-board-dialog";
import { CreateIssueDialog } from "../components/create-issue-dialog";
import { CanvasSidesDialog } from "../components/canvas-sides-dialog";
import { ActionMenu, type ActionMenuItem } from "../components/ui/action-menu";
import { useNotification } from "../components/ui/snackbar";
import { IssueProjectLabel } from "../components/issue-project-label";
import { IssueStateBadge } from "../components/lifecycle";
import { ExternalLinks } from "../components/plugin-issue";
import { Button, ErrorNotice, Loading, Modal } from "../components/ui/primitives";
import { DeadlineBadge } from "../components/deadline-badge";
import { effectiveDeadlineAt } from "../lib/deadline-time";
import { IssueDetails } from "./detail";
import type { ExternalLink } from "../../shared/plugins";
import { useIssueClipboard } from "../lib/use-issue-clipboard";
import "@xyflow/react/dist/style.css";
import "./dependency-canvas.css";

type SelectionDialog = { kind: "labels" | "mentions" | "board" | "parent"; issues: Issue[] };
type CardAction = "sides" | "remove" | "dependencies" | "parent" | "close" | "reopen";
// `dependent`: may start a new arrow (edit permission); `prerequisite`: may receive one.
// `writable`: the issue may be edited; `readOnly`: the view's layout cannot change.
type IssueNode = Node<{ issue: Issue; locked: boolean; readOnly: boolean; writable: boolean; dependent: boolean; prerequisite: boolean; sides: CanvasCardSides; select: (id: string, selected: boolean) => void; open: (event: MouseEvent<HTMLAnchorElement>, issue: Issue) => void; onLinksChange: (id: string, links: readonly ExternalLink[] | null) => void; action: (id: string, action: CardAction) => void }, "issue">;
const handlePositions: Record<CanvasSide, Position> = { top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left };
const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();
function CanvasIssue({ id, data, selected, positionAbsoluteX, positionAbsoluteY }: NodeProps<IssueNode>) {
  const deadlineAt = effectiveDeadlineAt(data.issue);
  const completed = data.issue.state === "closed" && (data.issue.closeReason ?? "completed") === "completed";
  const { number } = data.issue, closed = data.issue.state === "closed";
  // While an arrow is dragged, this card's drop target is its Blocks side closest to
  // the arrow's start, which is also where the new arrow will usually end.
  const drag = useConnection(connection => connection.inProgress ? { x: connection.from.x, y: connection.from.y, side: connection.fromPosition as CanvasSide } : null);
  const width = useStore(state => state.nodeLookup.get(id)?.measured.width ?? 0);
  const height = useStore(state => state.nodeLookup.get(id)?.measured.height ?? 0);
  const dropSide = drag ? closestSide(drag, drag.side, { x: positionAbsoluteX, y: positionAbsoluteY, width, height }, sidesWithRole(data.sides, "dependents")) : undefined;
  const unavailable = [
    data.readOnly && "This view is read-only, so you cannot change arrow sides or remove cards.",
    !data.writable && `You cannot edit !${number}, so you cannot add its dependencies or ${closed ? "reopen" : "close"} it.`,
  ].filter(Boolean).join(" ");
  const menu: ActionMenuItem[] = [
    { id: "sides", label: "Arrow sides…", icon: <Waypoints size={15} aria-hidden="true" />, disabled: data.readOnly, onSelect: () => data.action(id, "sides") },
    { id: "remove", label: "Remove from canvas", icon: <EyeOff size={15} aria-hidden="true" />, disabled: data.readOnly, onSelect: () => data.action(id, "remove") },
    { id: "dependencies", label: "Add dependencies…", icon: <GitBranchPlus size={15} aria-hidden="true" />, separated: true, disabled: !data.writable, onSelect: () => data.action(id, "dependencies") },
    { id: "parent", label: "Make dependency of…", icon: <ListTree size={15} aria-hidden="true" />, onSelect: () => data.action(id, "parent") },
    closed
      ? { id: "reopen", label: "Reopen issue", icon: <CircleDot size={15} aria-hidden="true" />, disabled: !data.writable, onSelect: () => data.action(id, "reopen") }
      : { id: "close", label: "Close issue", icon: <CircleCheck size={15} aria-hidden="true" />, disabled: !data.writable, onSelect: () => data.action(id, "close") },
  ];
  return <article className={`canvas-issue${selected ? " is-selected" : ""}${completed ? " is-completed" : ""}`}>
    {/* Every side always has both handles, so arrows never point at a missing handle
      * while sides change; sides without that role hide theirs (`canvas-handle-anchor`)
      * and only anchor arrows of a kind the card has no side for. While an arrow is
      * dragged, the drop-target side's handle covers the whole card. */}
    {CANVAS_SIDES.map(side => {
      const role = data.sides[side];
      return <Fragment key={side}>
        <Handle id={`in-${side}`} type="target" position={handlePositions[side]} className={role === "dependents" ? undefined : "canvas-handle-anchor"}
          isConnectable={data.prerequisite && role === "dependents"} isConnectableStart={false} isConnectableEnd={!drag || side === dropSide} />
        <Handle id={`out-${side}`} type="source" position={handlePositions[side]} className={role === "dependencies" ? undefined : "canvas-handle-anchor"}
          isConnectable={data.dependent && role === "dependencies"} isConnectableEnd={false}
          title={data.dependent && role === "dependencies" ? `Drag onto another card to make !${number} depend on it` : undefined} />
      </Fragment>;
    })}
    <div className="canvas-issue-meta"><input className="nodrag nopan" type="checkbox" aria-label={`Select issue ${number}`} checked={!!selected} disabled={data.locked}
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onChange={event => data.select(data.issue.id, event.target.checked)} />!{number}
      <IssueStateBadge state={data.issue.state} closeReason={data.issue.closeReason} />
      {/* The menu must neither drag, pan, zoom nor select the card, nor reach its keyboard handling. */}
      <div className="canvas-issue-menu nodrag nopan nowheel nokey" onClick={stopPropagation} onDoubleClick={stopPropagation} onKeyDown={stopPropagation}>
        <ActionMenu label={`Actions for !${number}`} items={menu} note={unavailable || undefined} disabled={data.locked} triggerClassName="canvas-issue-menu-trigger" />
      </div></div>
    <Link className="canvas-issue-title nodrag" data-issue-id={data.issue.id} data-issue-hover-card="off" to={issuePath(data.issue)} onClick={event => {
      // Modifier-click selects the card, including when the pointer is on its title.
      if (event.ctrlKey || event.metaKey || event.shiftKey) event.preventDefault();
      else data.open(event, data.issue);
    }}>{data.issue.title}</Link>
    <div className="canvas-issue-details">
      <IssueProjectLabel issue={data.issue} />
      {deadlineAt && <DeadlineBadge at={deadlineAt} />}
      {data.issue.labels.slice(0, 3).map(label => <span className="tag" key={label} title={label}>{label}</span>)}
    </div>
    <div className="nodrag nopan" onKeyDown={event => event.stopPropagation()}><ExternalLinks issue={data.issue} compact onLinksChange={data.onLinksChange} /></div>
  </article>;
}
const nodeTypes = { issue: CanvasIssue };

type DependencyEdgeData = { dependent: number; prerequisite: number; active: boolean; editable: boolean; disabled: boolean; focus: boolean; remove: (source: string, target: string) => void; close: () => void };
type DependencyEdge = Edge<DependencyEdgeData, "dependency">;
/** An arrow from a dependent to its prerequisite; when active it offers removal. */
function DependencyArrow({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, interactionWidth, data }: EdgeProps<DependencyEdge>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={interactionWidth} />
    {data?.active && <DependencyActions id={id} source={source} target={target} x={labelX} y={labelY} data={data} />}
  </>;
}
/** Readable at any zoom and screen size: the bar is drawn in screen space over the
 * canvas, below the arrow's midpoint (above it near the bottom), clamped inside. */
function DependencyActions({ id, source, target, x, y, data }: { id: string; source: string; target: string; x: number; y: number; data: DependencyEdgeData }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const domNode = useStore(state => state.domNode);
  const [tx, ty, zoom] = useStore(state => state.transform);
  const paneWidth = useStore(state => state.width), paneHeight = useStore(state => state.height);
  // Measured before the browser paints, so the first placement is never visible.
  useLayoutEffect(() => {
    const element = ref.current;
    if (element) setSize(current => current?.width === element.offsetWidth && current.height === element.offsetHeight ? current : { width: element.offsetWidth, height: element.offsetHeight });
  });
  if (!domNode) return null;
  const margin = 8, gap = 10, anchorX = x * zoom + tx, anchorY = y * zoom + ty;
  const width = size?.width ?? 0, height = size?.height ?? 0;
  const left = Math.max(margin, Math.min(anchorX - width / 2, paneWidth - margin - width));
  const top = Math.max(margin, Math.min(anchorY + gap + height <= paneHeight - margin ? anchorY + gap : anchorY - gap - height, paneHeight - margin - height));
  return createPortal(<div ref={ref} className="canvas-edge-actions nodrag nopan nowheel" role="group" aria-label={`Dependency of !${data.dependent} on !${data.prerequisite}`}
    style={{ left, top, maxWidth: Math.max(160, Math.min(280, paneWidth - 2 * margin)) }}
    // React events bubble to the arrow through the portal; a click here must not toggle it.
    onClick={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      data.close();
      domNode.querySelector<SVGGElement>(`.react-flow__edge[data-id="${CSS.escape(id)}"]`)?.focus();
    }}>
    <span>!{data.dependent} depends on !{data.prerequisite}</span>
    {data.editable
      ? <Button type="button" variant="secondary" disabled={data.disabled} autoFocus={data.focus} onClick={() => data.remove(source, target)}>Remove dependency</Button>
      : <span className="muted">You cannot edit !{data.dependent}</span>}
  </div>, domNode);
}
const edgeTypes = { dependency: DependencyArrow };

export function DependencyCanvasPage({ view, onViewChanged }: { view: ViewSummary; onViewChanged: (view: ViewSummary) => void }) {
  const { workspace } = useWorkspace();
  return workspace ? <CanvasView key={`${workspace.id}:${view.id}`} slug={workspace.slug} view={view} onViewChanged={onViewChanged} /> : <p>Select a workspace to view your canvas.</p>;
}

function CanvasView({ slug, view, onViewChanged }: { slug: string; view: ViewSummary; onViewChanged: (view: ViewSummary) => void }) {
  const endpoint = `/api/views/${encodeURIComponent(view.id)}/canvas`;
  const readOnly = view.access !== "write";
  const { theme } = useTheme();
  const { workspace, projects, users, refresh } = useWorkspace();
  const notify = useNotification();
  const [dialog, setDialog] = useState<SelectionDialog | null>(null);
  const [dependencyDialog, setDependencyDialog] = useState<{ issues: Issue[]; mode: DependencyAction } | null>(null);
  // Cards whose arrow sides are being edited.
  const [sidesDialog, setSidesDialog] = useState<string[] | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [changingState, setChangingState] = useState<"open" | "closed" | null>(null);
  const [edgeAction, setEdgeAction] = useState<"adding" | "removing" | null>(null);
  // The arrow whose actions are shown; `focus` when opened from the keyboard.
  const [activeEdge, setActiveEdge] = useState<{ id: string; focus: boolean } | null>(null);
  const actionPending = useRef(false);
  const interactionLocked = useRef(false);
  const [flow, setFlow] = useState<ReactFlowInstance<IssueNode, DependencyEdge> | null>(null);
  const [graph, setGraph] = useState<CanvasResponse | null>(null);
  const [draft, setDraft] = useState<CanvasState | null>(null);
  const [saved, setSaved] = useState<CanvasResponse | null>(null);
  const [placement, setPlacement] = useState<{ ids: string[]; baseline: boolean } | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [boards, setBoards] = useState<Record<string, BoardSettings>>({});
  const [nodes, setNodes] = useState<IssueNode[]>([]);
  const selectNode = useCallback((id: string, selected: boolean) => {
    if (!interactionLocked.current) setNodes(items => items.map(node => node.id === id ? { ...node, selected } : node));
  }, []);
  const selection = nodes.filter(node => node.selected).map(node => node.id);
  const selectedIssues = (graph?.issues ?? []).filter(issue => selection.includes(issue.id));
  const writableIds = useMemo(() => new Set((graph?.issues ?? []).filter(issue => issue.access === "full" && !projects.some(project => project.id === issue.projectId && project.archivedAt)).map(issue => issue.id)), [graph?.issues, projects]);
  const canCreateParent = canCreateInWorkspace(workspace) || projects.some(project => !project.archivedAt && canCreateIssues(project.access));
  const [query, setQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [creatingRoot, setCreatingRoot] = useState(false);
  const [pendingRoot, setPendingRoot] = useState<string | null>(null);
  const pickerTrigger = useRef<HTMLButtonElement>(null);
  const pickerSearch = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = !readOnly && !!draft && !!saved && !sameCanvasDraft(draft, saved.canvas);
  const [saveError, setSaveError] = useState(false);
  const [fitVersion, setFitVersion] = useState(0);
  const alive = useRef(true);
  const pending = useRef(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [graphStale, setGraphStale] = useState(false);
  const preview = useIssuePreview({ issues: graph?.issues ?? [], blocked: () => actionPending.current, canNavigateAway: confirmUnsavedChanges });
  const clipboard = useIssueClipboard(preview.collection, selectedIssues);
  const onLinksChange = clipboard.onExternalLinksChange;
  const openDetailsRef = useRef(preview.openDetails);
  openDetailsRef.current = preview.openDetails;
  const openDetails = useCallback((event: MouseEvent<HTMLAnchorElement>, issue: Issue) => openDetailsRef.current(event, issue), []);
  useWorkspaceDraftGuard(dirty, busy || !!changingState);
  const locked = busy || !!placement || !!changingState || !!dialog || !!dependencyDialog || !!edgeAction;
  const configLocked = readOnly || locked;
  interactionLocked.current = locked;
  const scoped = useMemo(() => ({ headers: { "X-Workspace-Slug": slug } }), [slug]);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const accept = useCallback((data: CanvasResponse) => {
    // Cards without saved coordinates keep their current default placement when the
    // canvas reloads, so editing an arrow or an issue never rearranges the cards.
    const baseline = savedRef.current?.canvas.positions ?? {};
    const kept = Object.fromEntries(data.issues.flatMap(issue => baseline[issue.id] ? [[issue.id, baseline[issue.id]!]] : []));
    const known = { ...data, canvas: { ...data.canvas, positions: { ...kept, ...data.canvas.positions } } };
    const normalized = { ...known, canvas: { ...known.canvas, positions: canvasPositions(known) } };
    setGraph(normalized);
    setDraft(normalized.canvas);
    setSaved(normalized);
    const ids = data.issues.filter(issue => !known.canvas.positions[issue.id]).map(issue => issue.id);
    setPlacement(ids.length ? { ids, baseline: true } : null);
    setSaveError(false);
    setGraphStale(false);
  }, []);
  const load = useCallback(async () => {
    if (pending.current || actionPending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setNeedsRefresh(false);
    try {
      const [data, available] = await Promise.all([
        api<CanvasResponse>(endpoint, scoped),
        api<{ issues: Issue[]; boards: Record<string, BoardSettings> }>("/api/issues", scoped),
      ]);
      if (!alive.current) return;
      accept(data);
      setIssues(available.issues.filter(issue => issue.state !== "draft"));
      setBoards(available.boards);
    } catch (cause) {
      if (alive.current) setError(message(cause));
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }, [scoped, accept, endpoint]);
  // The picker lists issues created elsewhere (or in this tab) since the page loaded.
  const loadAvailable = useCallback(async () => {
    setPickerLoading(true);
    try {
      const available = await api<{ issues: Issue[]; boards: Record<string, BoardSettings> }>("/api/issues", scoped);
      if (!alive.current) return;
      setIssues(available.issues.filter(issue => issue.state !== "draft"));
      setBoards(available.boards);
    } catch (cause) {
      if (alive.current) setError(message(cause));
    } finally {
      if (alive.current) setPickerLoading(false);
    }
  }, [scoped]);
  useEffect(() => {
    alive.current = true;
    void load();
    return () => { alive.current = false; };
  }, [load]);

  useEffect(() => {
    if (!pendingRoot || !draft || configLocked || pending.current || actionPending.current) return;
    setPendingRoot(null);
    if (!draft.rootIds.includes(pendingRoot)) void stage(addCanvasRoots(draft, [pendingRoot]));
  });

  async function save(rebase = false) {
    if (!draft || !dirty || configLocked || pending.current || actionPending.current) return;
    const next = draft;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      // Rebasing is an explicit user choice: never silently overwrite another tab.
      const revision = rebase ? (await api<CanvasResponse>(endpoint, scoped)).canvas.revision : next.revision;
      const data = await api<CanvasResponse>(endpoint, { ...scoped, method: "PUT", body: JSON.stringify({ ...next, revision }) });
      if (alive.current) accept(data);
    } catch (cause) {
      if (alive.current) {
        setSaveError(true);
        setError(`${message(cause)} Your canvas changes are still here. Retry Save, discard your changes, or explicitly replace the saved canvas.`);
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  // Resolving membership is read-only: only Save can persist canvas settings.
  async function stage(next: CanvasState) {
    if (configLocked || pending.current || actionPending.current) return;
    setError("");
    setSaveError(false);
    await resolve(next, "Could not update the preview; your previous canvas changes are unchanged.");
  }
  async function resolve(next: CanvasState, failure: string) {
    pending.current = true;
    setBusy(true);
    try {
      const data = await api<CanvasResponse>(`${endpoint}/preview`, { ...scoped, method: "POST", body: JSON.stringify(next) });
      if (!alive.current) return;
      setGraph(data);
      setDraft({ ...data.canvas, positions: canvasPositions(data) });
      const ids = data.issues.filter(issue => !next.positions[issue.id]).map(issue => issue.id);
      setPlacement(ids.length ? { ids, baseline: false } : null);
    } catch (cause) {
      if (alive.current) setError(`${message(cause)} ${failure}`);
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function discard() {
    if (configLocked || !saved || !window.confirm("Discard your unsaved canvas changes?")) return;
    setGraph(saved);
    setDraft(saved.canvas);
    setError("");
    setSaveError(false);
  }
  // Issue edits remain independent writes. Never replace a local canvas draft
  // with a background refresh; refresh once it has been saved or discarded.
  useEffect(() => {
    if (!locked && !dirty && needsRefresh) void load();
  }, [locked, dirty, needsRefresh, load]);
  // Meanwhile, re-resolve unsaved changes in place so new or removed arrows show.
  useEffect(() => {
    if (locked || !dirty || !graphStale || !draft || pending.current || actionPending.current) return;
    setGraphStale(false);
    void resolve(draft, "Could not refresh dependency arrows; your canvas changes are unchanged. Save or discard them, then refresh.");
  }, [locked, dirty, graphStale, draft]);
  function refreshAfterEdit() {
    // Async issue saves can retain an older callback from before a canvas edit.
    // Only the current-render effect may decide whether a refresh is safe.
    setNeedsRefresh(true);
    setGraphStale(true);
  }
  function issuesChanged(updated: Issue[]) {
    const changes = new Map(updated.map(issue => [issue.id, issue]));
    setIssues(items => [...items.filter(issue => !changes.has(issue.id)), ...updated.filter(issue => issue.state !== "draft")]);
    setGraph(value => value && ({ ...value, issues: value.issues.map(issue => changes.get(issue.id) ?? issue) }));
    refreshAfterEdit();
  }
  function issueChanged(updated: Issue) { issuesChanged([updated]); }
  function issueDeleted(deleted: DeletedIssue) {
    preview.dismissDetails();
    setIssues(items => items.filter(issue => issue.id !== deleted.id));
    setGraph(value => value && ({ ...value, issues: value.issues.filter(issue => issue.id !== deleted.id),
      edges: value.edges.filter(edge => edge.source !== deleted.id && edge.target !== deleted.id) }));
    // The saved canvas forgot it already; reload, or re-resolve unsaved changes.
    refreshAfterEdit();
    void refresh().catch(cause => notify(`Issue deleted, but workspace counts could not refresh: ${message(cause)}`, "error"));
  }
  function boardChanged(id: string, settings: BoardSettings) {
    setBoards(value => ({ ...value, [id]: settings }));
    // Lane-entry actions can change issue content, state, and dependencies.
    refreshAfterEdit();
  }
  function clearSelection(ids = selection) {
    setNodes(items => items.map(node => ids.includes(node.id) ? { ...node, selected: false } : node));
  }
  function prepareAction(targets: Issue[], allDetails = false) {
    if (locked || pending.current || actionPending.current || !targets.length) return false;
    // Never overwrite or leave a selected issue's unsaved editor silently.
    if (preview.selectedId && (allDetails || targets.some(issue => issue.id === preview.selectedId))) {
      if (!preview.canLeaveDetails()) return false;
      preview.dismissDetails();
    }
    return true;
  }
  function openAction(kind: SelectionDialog["kind"], ids = selection) {
    const targets = selectedIssues.filter(issue => ids.includes(issue.id));
    if (kind === "parent" ? !canCreateParent || targets.some(issue => issue.state === "draft") : targets.some(issue => !writableIds.has(issue.id))) return;
    if (!prepareAction(targets, kind === "parent" || kind === "board")) return;
    setDialog({ kind, issues: targets });
  }
  function editDependencies(ids: string[], mode: DependencyAction) {
    // Card menus act on one card whether or not it is selected.
    const targets = (graph?.issues ?? []).filter(issue => ids.includes(issue.id));
    if (targets.some(issue => issue.state === "draft") || mode === "dependencies" && targets.some(issue => !writableIds.has(issue.id))) return;
    if (!prepareAction(targets, true)) return;
    setDependencyDialog({ issues: targets, mode });
  }
  async function changeIssueState(ids: string[], state: "open" | "closed") {
    const targets = (graph?.issues ?? []).filter(issue => ids.includes(issue.id) && writableIds.has(issue.id) && issue.state === (state === "closed" ? "open" : "closed"));
    if (!prepareAction(targets)) return;
    actionPending.current = true;
    setChangingState(state);
    const updated: Issue[] = [];
    const failures: string[] = [];
    const outcome = state === "closed" ? "closed" : "reopened";
    try {
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, targets.length) }, async () => {
        while (next < targets.length) {
          const target = targets[next++]!;
          try {
            const result = await api<{ issue: Issue }>(`/api/issues/${target.id}`, { ...scoped, method: "PATCH", body: JSON.stringify({ state }) });
            updated.push(result.issue);
          } catch (cause) { failures.push(`!${target.number}: ${message(cause)}`); }
        }
      }));
      if (!alive.current) return;
      if (updated.length) {
        issuesChanged(updated);
        // Failed items remain selected; retries never repeat successful writes.
        clearSelection(updated.map(issue => issue.id));
        try { await refresh(); }
        catch (cause) { failures.push(`Changes saved, but workspace counts could not refresh: ${message(cause)}`); }
      }
      notify(`${updated.length} of ${targets.length} issues ${outcome}.${failures.length ? ` ${failures.join("; ")}` : ""}`, failures.length ? "error" : "success");
    } finally {
      actionPending.current = false;
      if (alive.current) setChangingState(null);
    }
  }
  // Arrows are saved Markdown, not canvas settings: drawing or removing one edits
  // the dependent issue right away, with its issue permissions, in any view.
  const edgeIds = useMemo(() => new Set((graph?.edges ?? []).map(edge => `${edge.source}:${edge.target}`)), [graph?.edges]);
  const isValidConnection = useCallback((connection: Connection | DependencyEdge) => !interactionLocked.current
    && !!connection.source && !!connection.target && connection.source !== connection.target
    && writableIds.has(connection.source) && !edgeIds.has(`${connection.source}:${connection.target}`), [writableIds, edgeIds]);
  async function connect({ source, target }: Connection) {
    const dependent = graph?.issues.find(issue => issue.id === source), prerequisite = graph?.issues.find(issue => issue.id === target);
    if (!dependent || !prerequisite || !isValidConnection({ source, target, sourceHandle: null, targetHandle: null }) || !prepareAction([dependent])) return;
    actionPending.current = true;
    setEdgeAction("adding");
    try {
      const result = await api<{ issues: Issue[] }>("/api/issues/dependencies", { ...scoped, method: "POST", body: JSON.stringify({ issueIds: [dependent.id], dependencyIds: [prerequisite.id] }) });
      if (!alive.current) return;
      issuesChanged(result.issues);
      notify(`!${dependent.number} now depends on !${prerequisite.number}.`);
    } catch (cause) {
      if (alive.current) notify(`Could not add the dependency: ${message(cause)}`, "error");
    } finally {
      actionPending.current = false;
      if (alive.current) setEdgeAction(null);
    }
  }
  async function removeDependency(source: string, target: string) {
    const dependent = graph?.issues.find(issue => issue.id === source), prerequisite = graph?.issues.find(issue => issue.id === target);
    if (!dependent || !prerequisite || !writableIds.has(source) || locked || pending.current || actionPending.current) return;
    if (!window.confirm(`Remove the dependency of !${dependent.number} on !${prerequisite.number}? This removes !${prerequisite.number} from the dependency directives in !${dependent.number}'s Markdown, including comments you can edit. No issue is deleted; the !${prerequisite.number} card stays on this canvas only while it is a root or in a root's dependency chain.`)) return;
    if (!prepareAction([dependent])) return;
    actionPending.current = true;
    setEdgeAction("removing");
    try {
      const result = await api<{ issues: Issue[] }>("/api/issues/dependencies/remove", { ...scoped, method: "POST", body: JSON.stringify({ edges: [{ issueId: dependent.id, dependencyId: prerequisite.id }] }) });
      if (!alive.current) return;
      setActiveEdge(null);
      issuesChanged(result.issues);
      notify(`!${dependent.number} no longer depends on !${prerequisite.number}.`);
    } catch (cause) {
      if (alive.current) notify(`Could not remove the dependency: ${message(cause)}`, "error");
    } finally {
      actionPending.current = false;
      if (alive.current) setEdgeAction(null);
    }
  }
  const removeRef = useRef(removeDependency);
  removeRef.current = removeDependency;
  const removeEdge = useCallback((source: string, target: string) => { void removeRef.current(source, target); }, []);
  const closeEdge = useCallback(() => setActiveEdge(null), []);
  useEffect(() => {
    if (activeEdge && !edgeIds.has(activeEdge.id)) setActiveEdge(null);
  }, [activeEdge, edgeIds]);

  // Arrow sides are canvas layout, like positions: they stay in this tab until Save canvas.
  function openSides(ids: string[]) {
    const shown = ids.filter(id => graph?.issues.some(issue => issue.id === id));
    if (!configLocked && draft && shown.length) setSidesDialog(shown);
  }
  function applySides(ids: string[], changes: CanvasSideChanges) {
    if (configLocked || pending.current || actionPending.current) return;
    setDraft(current => current && ({ ...current, sides: changeCanvasSides(current.sides, ids, changes) }));
    setSidesDialog(null);
  }
  // Each card's ⋮ menu: layout changes need view write access, issue actions issue access.
  function cardAction(id: string, action: CardAction) {
    switch (action) {
      case "sides": openSides([id]); break;
      case "remove": if (draft) void stage(removeCanvasIssues(draft, [id])); break;
      case "dependencies": case "parent": editDependencies([id], action); break;
      case "close": void changeIssueState([id], "closed"); break;
      case "reopen": void changeIssueState([id], "open"); break;
    }
  }
  const cardActionRef = useRef(cardAction);
  cardActionRef.current = cardAction;
  const onCardAction = useCallback((id: string, action: CardAction) => cardActionRef.current(id, action), []);

  useEffect(() => {
    if (!graph || !draft) return;
    // Preserve dimensions, selection, and other React Flow state when graph data
    // changes. Selection is owned solely by nodes, never mirrored back by an effect.
    setNodes(current => {
      const previous = new Map(current.map(node => [node.id, node]));
      return graph.issues.map(issue => ({
        ...previous.get(issue.id),
        id: issue.id, type: "issue", position: draft.positions[issue.id] ?? { x: 0, y: 0 },
        data: { issue, locked, readOnly, writable: writableIds.has(issue.id), dependent: !locked && writableIds.has(issue.id), prerequisite: !locked,
          sides: canvasCardSides(draft.sides, issue.id), select: selectNode, open: openDetails, onLinksChange, action: onCardAction },
        // Measure new cards without flashing a piled-up placeholder layout.
        style: placement?.ids.includes(issue.id) ? { opacity: 0 } : undefined,
      }));
    });
  }, [graph, draft, openDetails, selectNode, onLinksChange, onCardAction, locked, readOnly, placement, writableIds]);
  const sizes = useMemo(() => Object.fromEntries(nodes.filter(node => node.measured?.width && node.measured?.height)
    .map(node => [node.id, { width: node.measured!.width!, height: node.measured!.height! }])) as Record<string, CanvasNodeSize>, [nodes]);
  const measured = !!graph?.issues.length && graph.issues.every(issue => sizes[issue.id]);
  useEffect(() => {
    if (!placement || !measured || !graph || !draft) return;
    const positions = placeNewCanvasNodes({ ...graph, canvas: draft }, sizes, placement.ids);
    setDraft({ ...draft, positions });
    // Filling absent server coordinates on load is a default, not a user edit.
    if (placement.baseline) setSaved(current => current && ({ ...current, canvas: { ...current.canvas, positions } }));
    setPlacement(null);
    setFitVersion(version => version + 1);
  }, [placement, measured, graph, draft, sizes]);
  const numbers = useMemo(() => new Map((graph?.issues ?? []).map(issue => [issue.id, issue.number])), [graph?.issues]);
  // Each arrow uses the closest pair of its cards' sides, as "from:to" per edge. The key
  // only changes when a route does, so moving cards rebuilds the arrows just then.
  const routes = useMemo(() => {
    const rects = new Map(nodes.map(node => [node.id, { ...node.position, width: node.measured?.width ?? 260, height: node.measured?.height ?? 220 }]));
    return (graph?.edges ?? []).map(edge => {
      const source = rects.get(edge.source), target = rects.get(edge.target);
      const route = source && target ? arrowSides(source, canvasCardSides(draft?.sides, edge.source), target, canvasCardSides(draft?.sides, edge.target)) : { source: "right", target: "left" };
      return `${route.source}:${route.target}`;
    }).join(" ");
  }, [nodes, graph?.edges, draft?.sides]);
  // Arrows are never React Flow-selectable, so selecting cards (including with a
  // selection box) can never pick up arrows for removal.
  const edges = useMemo(() => {
    const sides = routes.split(" ");
    return (graph?.edges ?? []).map((edge, index): DependencyEdge => {
      const id = `${edge.source}:${edge.target}`, active = activeEdge?.id === id;
      const [from = "right", to = "left"] = sides[index]?.split(":") ?? [];
      const editable = writableIds.has(edge.source);
      const dependent = numbers.get(edge.source)!, prerequisite = numbers.get(edge.target)!;
      return { ...edge, id, type: "dependency", sourceHandle: `out-${from}`, targetHandle: `in-${to}`, selectable: false, focusable: editable,
        markerEnd: { type: MarkerType.ArrowClosed }, ariaLabel: `!${dependent} depends on !${prerequisite}`,
        className: `${editable ? "is-editable" : ""}${active ? " is-active" : ""}`,
        data: { dependent, prerequisite, active, editable, disabled: locked, focus: active && !!activeEdge?.focus, remove: removeEdge, close: closeEdge },
        domAttributes: editable ? { onKeyDown: event => {
          // Keys pressed in its action bar bubble here through the React tree.
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter") { event.preventDefault(); setActiveEdge({ id, focus: true }); }
          else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); removeEdge(edge.source, edge.target); }
          else if (event.key === "Escape") setActiveEdge(null);
        } } : undefined,
      };
    });
  }, [graph?.edges, routes, numbers, locked, writableIds, activeEdge, removeEdge, closeEdge]);
  function organize() {
    if (!draft || !graph || configLocked || !measured) return;
    setDraft({ ...draft, positions: autoOrganizeCanvas({ ...graph, canvas: draft }, sizes) });
    setFitVersion(version => version + 1);
  }
  const results = issues.filter(issue => !draft?.rootIds.includes(issue.id) && `${issue.number} ${issue.title}`.toLowerCase().includes(query.trim().replace(/^[!#]/, "").toLowerCase())).slice(0, 30);
  // Fit only when the set of cards changes: arrow edits can reorder the same cards.
  const graphKey = graph?.issues.map(issue => issue.id).sort().join(",") ?? "";
  // Auto-organize and new-card placement follow the way most cards' arrows point.
  const arrowFlow = useMemo(() => graph ? canvasFlow({ ...graph, canvas: { ...graph.canvas, hiddenIds: draft?.hiddenIds ?? [], sides: draft?.sides } }) : "right",
    [graph, draft?.hiddenIds, draft?.sides]);
  useEffect(() => {
    if (!flow || !graphKey || placement) return;
    const frame = requestAnimationFrame(() => { void flow.fitView({ padding: 0.2, duration: 200 }); });
    return () => cancelAnimationFrame(frame);
  }, [flow, graphKey, fitVersion, placement]);

  return <div className={`dependency-canvas-page${preview.hasDetails && !preview.expanded ? " has-detail" : ""}`} style={{ "--issue-sidebar-width": `${preview.sidebarWidth}px` } as CSSProperties}>
    <div className="dependency-canvas-main" ref={preview.collection} tabIndex={-1}>
      <header className="canvas-heading">
        <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to={workspacePath(slug, "/views")}>Views</Link></nav>
        <div className="views-heading"><div><h1>{view.name}</h1><ViewVisibility view={view} /></div>
          <ViewActionsMenu view={view} slug={slug}
            lockReason={dirty ? "Save or discard canvas changes before changing or deleting this view."
              : locked ? "Wait for the current action to finish before changing or deleting this view." : undefined}
            beforeManage={() => { if (!preview.canLeaveDetails()) return false; preview.dismissDetails(); return true; }} onChanged={onViewChanged} />
        </div>
        <p className="muted">Root issues include their visible dependency chains. Arrows point to prerequisites. Drag from a card's filled dot onto another card to add a dependency; click an arrow to remove it. Use a card's ⋮ menu to choose its arrow sides or remove it.</p>
        {readOnly && <p className="view-read-only-note">This view is read-only. You can select, pan, zoom, refresh, and edit issues and their dependencies you have permission to edit; the saved canvas cannot be changed.</p>}
      </header>
      <div className="canvas-toolbar">
        <Button ref={pickerTrigger} disabled={configLocked || !draft} onClick={() => { setQuery(""); setPickerOpen(true); void loadAvailable(); }}>Add issues to canvas</Button>
        <Button variant="secondary" disabled={configLocked || !selection.length} onClick={() => draft && void stage(removeCanvasIssues(draft, selection))}>Remove selected ({selection.length})</Button>
        <Button variant="secondary" disabled={configLocked || !measured} title={`Rearrange all cards so arrows point ${arrowFlow}, the way most cards' arrow sides point`} onClick={organize}>Auto-organize</Button>
        <Button disabled={configLocked || !dirty} onClick={() => void save()}>Save canvas</Button>
        <Button variant="secondary" disabled={configLocked || !dirty} onClick={discard}>Discard changes</Button>
        <Button variant="secondary" disabled={locked} onClick={() => { if ((!dirty || window.confirm("Discard your unsaved canvas changes and reload?"))) void load(); }}>Refresh canvas</Button>
        <Button variant="secondary" disabled={configLocked || !draft || (!draft.rootIds.length && !draft.hiddenIds.length)} onClick={() => { if (draft && window.confirm("Clear your canvas? This does not delete any issues. Save to persist or discard to undo.")) void stage({ ...draft, rootIds: [], hiddenIds: [], positions: {}, sides: {} }); }}>Clear canvas</Button>
        <span role="status" className="muted">{edgeAction === "adding" ? "Adding dependency…" : edgeAction === "removing" ? "Removing dependency…" : busy ? "Saving or loading…" : readOnly ? "Read-only view" : dirty ? "Unsaved canvas changes" : graph ? "No unsaved canvas changes" : ""}</span>
      </div>
      <IssueSelectionActions issues={selectedIssues} writableIds={writableIds} busy={locked} onCopy={() => void clipboard.copy()}
        closing={changingState === "closed"} reopening={changingState === "open"} label="Selected canvas issue actions" className="canvas-selection-actions"
        onClose={ids => void changeIssueState(ids, "closed")} onReopen={ids => void changeIssueState(ids, "open")}
        onMention={ids => openAction("mentions", ids)} onTag={ids => openAction("labels", ids)} onSendToBoard={ids => openAction("board", ids)}
        onDependencies={editDependencies}
        onCreateParent={canCreateParent ? () => openAction("parent") : undefined} onClear={() => clearSelection()}>
        {!readOnly && <Button type="button" variant="secondary" disabled={configLocked} title="Choose where arrows attach to the selected cards" onClick={() => openSides(selection)}>Arrow sides…</Button>}
      </IssueSelectionActions>
      {clipboard.feedback}
      <ErrorNotice error={error} />
      {error && <div className="canvas-toolbar">
        {!graph && <Button disabled={locked} onClick={() => void load()}>Retry loading</Button>}
        {saveError && dirty && <Button variant="secondary" disabled={locked} onClick={() => { if (window.confirm("Replace the latest saved canvas with your local roots, hidden cards, positions and arrow sides? Changes from another tab will be overwritten.")) void save(true); }}>Replace saved canvas with my changes</Button>}
      </div>}
      {!graph ? busy ? <Loading /> : null : <>
        <div className="canvas-surface" ref={surface} aria-label="Issue dependency graph">
          <ReactFlow<IssueNode, DependencyEdge> colorMode={theme} onInit={setFlow} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView fitViewOptions={{ padding: 0.2 }} nodesConnectable={!locked} nodesDraggable={!configLocked} elementsSelectable={!locked} deleteKeyCode={null} minZoom={0.15} maxZoom={2}
            selectionOnDrag selectionMode={SelectionMode.Partial} multiSelectionKeyCode={["Control", "Meta", "Shift"]} panOnDrag={[1, 2]} panActivationKeyCode="Space" edgesFocusable={false}
            connectOnClick={false} isValidConnection={isValidConnection} onConnect={connection => void connect(connection)} onConnectStart={() => setActiveEdge(null)}
            onEdgeClick={(_, edge) => { if (!locked) setActiveEdge(current => current?.id === edge.id ? null : { id: edge.id, focus: false }); }}
            onPaneClick={() => setActiveEdge(null)} onNodeClick={() => setActiveEdge(null)}
            // Card menus sit beside their card; close them rather than leave them behind.
            onMoveStart={() => surface.current?.querySelectorAll<HTMLElement>(".canvas-issue-menu [popover]:popover-open").forEach(menu => menu.hidePopover())}
            ariaLabelConfig={{ "edge.a11yDescription.default": "Press Enter to show actions for this dependency, Delete or Backspace to remove it, and Escape to close its actions." }}
            onNodesChange={changes => {
              // Keep selection and positions stable during saves and bulk actions.
              setNodes(items => applyNodeChanges(locked ? changes.filter(change => change.type === "dimensions") : readOnly ? changes.filter(change => change.type === "dimensions" || change.type === "select") : changes, items));
              const moved = changes.filter(change => change.type === "position" && change.position);
              if (moved.length && !configLocked && !pending.current) setDraft(current => {
                if (!current) return current;
                const positions = { ...current.positions };
                for (const change of moved) if (change.type === "position" && change.position) positions[change.id] = change.position;
                return { ...current, positions };
              });
            }}
            >
            <Background /><Controls showInteractive={false} />
          </ReactFlow>
          {!graph.issues.length && <div className="canvas-empty">{readOnly ? "This canvas has no accessible issues to show." : "Add an issue above to start your dependency canvas."}</div>}
        </div>
        <p className="muted canvas-help">Click a card to select it; use its checkbox, Ctrl/⌘-click, or Shift-click to select more. Drag on empty space to select multiple cards. Press Cmd+C or Ctrl+C to copy selected issues as Markdown. Hold Space and drag to pan. Open an issue title to edit it, subject to your issue permissions. Issue edits and selection-bar actions save separately from the view. Drag from a filled dot of an issue you can edit (on its right edge unless you changed its arrow sides) onto another card to make it depend on that issue: the reference joins the issue's dependency directive, or a new <code>Depends on:</code> line is added. Without a pointer, use Add dependencies in a card's ⋮ menu or the selection bar instead. Click an arrow, or Tab to it and press Enter, then choose Remove dependency (Delete also works) to remove the reference from the dependent issue's Markdown and from its comments you can edit. Arrow changes save immediately and are not undone by Discard changes. Each card's ⋮ menu also offers Make dependency of…, Close or Reopen issue, Remove from canvas, and Arrow sides…, which chooses the sides where arrows to the issue's prerequisites start (Depends on) and arrows from the issues it blocks end (Blocks); with several sides of a kind, each arrow uses the closest one.{!readOnly && <> To change several cards at once, select them and choose Arrow sides… in the selection bar. New cards are placed with space around existing cards, in the direction most cards' arrows point. Drag cards to arrange them, or Auto-organize to rearrange all cards in that direction. Canvas additions, removals, arrow sides and layout changes stay in this tab until Save canvas. Discard changes restores the last loaded or saved canvas; it does not undo issue edits. Remove selected only changes this canvas, never issues or dependencies. Removing a root also removes branches no longer reached by another root. Add a removed issue again to restore its card.</>}</p>
      </>}
    </div>
    {pickerOpen && <Modal title="Add issues to canvas" description="Add a published issue and its accessible dependency chain. Adding a removed issue restores its card."
      open onOpenChange={open => { if (!busy) setPickerOpen(open); }} className="canvas-picker"
      onOpenAutoFocus={event => { event.preventDefault(); pickerSearch.current?.focus(); }}
      onCloseAutoFocus={event => { event.preventDefault(); pickerTrigger.current?.focus(); }}>
      <label>Search published issues<input ref={pickerSearch} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Issue title or number" /></label>
      <ul aria-label="Issues to add">{results.map(issue => <li key={issue.id}><span>!{issue.number} {issue.title}</span><Button variant="secondary" disabled={locked} aria-label={`Add issue ${issue.number} to canvas`} onClick={() => draft && void stage(addCanvasRoots(draft, [issue.id]))}>Add</Button></li>)}</ul>
      {!results.length && <p className="muted">{pickerLoading ? "Loading issues…" : "No matching issues available to add."}</p>}
      {results.length === 30 && <p className="muted">Showing up to 30 matches. Refine your search for more.</p>}
      <ErrorNotice error={error} />
      <p className="muted" role="status">{busy ? "Loading preview…" : "Additions are local to this tab. Close this dialog and Save canvas to keep them."}</p>
      <div className="form-actions">
        {canCreateParent && <Button variant="secondary" disabled={locked} onClick={() => { setPickerOpen(false); setCreatingRoot(true); }}>Create issue and add</Button>}
        <Button variant="secondary" disabled={pickerLoading} onClick={() => void loadAvailable()}>Refresh list</Button>
        <Button variant="secondary" disabled={busy} onClick={() => setPickerOpen(false)}>Done</Button>
      </div>
    </Modal>}
    {creatingRoot && <CreateIssueDialog
      onCreated={created => {
        issueChanged(created);
        if (created.state !== "draft") setPendingRoot(created.id);
        else notify("Draft issues can't be added to the canvas until they're published.");
        void refresh().catch(cause => notify(`Issue created, but workspace counts could not refresh: ${message(cause)}`, "error"));
      }}
      onBoardChanged={boardChanged} onClose={() => setCreatingRoot(false)} canViewIssue={confirmUnsavedChanges} />}
    {dependencyDialog && <BulkDependencyDialog {...dependencyDialog} onSaved={updated => { issuesChanged(updated); notify("Dependencies updated."); }} onClose={() => setDependencyDialog(null)} />}
    {sidesDialog && draft && <CanvasSidesDialog key={sidesDialog.join(",")} cards={sidesDialog.map(id => canvasCardSides(draft.sides, id))} disabled={configLocked}
      subject={sidesDialog.length === 1 ? `!${numbers.get(sidesDialog[0]!) ?? ""}` : `${sidesDialog.length} selected cards`}
      onApply={changes => applySides(sidesDialog, changes)} onClose={() => setSidesDialog(null)} />}
    {dialog?.kind === "labels" && <BulkLabelDialog issueIds={dialog.issues.map(issue => issue.id)} existingLabels={issueTags(issues)}
      onSaved={updated => { issuesChanged(updated); notify(`Tags added to ${updated.length} issues.`); }} onClose={() => setDialog(null)} />}
    {dialog?.kind === "mentions" && <BulkTagDialog issueIds={dialog.issues.map(issue => issue.id)} users={users}
      onSaved={updated => { issuesChanged(updated); notify(`Mentions added to ${updated.length} issues.`); }} onClose={() => setDialog(null)} />}
    {dialog?.kind === "board" && <SendToBoardDialog issues={dialog.issues} onClose={() => setDialog(null)}
      onPlaced={(id, settings, ids) => { clearSelection(ids); boardChanged(id, settings); }} />}
    {dialog?.kind === "parent" && <CreateIssueDialog initialBody={`**Depends on:** ${dialog.issues.map(issue => `!${issue.number}`).join(", ")}`}
      onCreated={created => { issueChanged(created); void refresh().catch(cause => notify(`Issue created, but workspace counts could not refresh: ${message(cause)}`, "error")); }}
      onBoardChanged={boardChanged} onClose={() => setDialog(null)} canViewIssue={confirmUnsavedChanges} />}
    {preview.hasDetails && <IssueCollectionDetails preview={preview}>{panelActions => <IssueDetails id={preview.selectedId!} embedded existingTags={issueTags(issues)} boards={boards} panelActions={panelActions} onPendingChange={preview.onPendingChange} onSaved={issueChanged} onCreated={issueChanged} onDeleted={issueDeleted} onRelationshipsChanged={refreshAfterEdit} onBoardChanged={boardChanged} />}</IssueCollectionDetails>}
  </div>;
}
