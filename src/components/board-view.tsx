import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type DragEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { GripVertical, MessageSquare, Plus, Zap } from "lucide-react";
import type { Issue, Lane, BoardSettings, BoardLane, DependencyProgress } from "../../shared/types";
import { orderedLanes } from "../../shared/board";
import { issuePath, useWorkspace } from "../lib/workspace";
import { boardDropAnchor, boardOrderTarget, type BoardOrderAction } from "../lib/board-order";
import { boardIssueGroups, type BoardDependencyEdge } from "../lib/board-groups";
import { boardArrowTarget, boardSelectionRange, type BoardArrow } from "../lib/board-selection";
import { usePluginConfig, type PluginConfig } from "../lib/plugin-config";
import { ExternalLinks, hasPluginIssueActions, mayUsePluginActions, PluginMenuItems } from "./plugin-issue";
import { R5dLinkWorkDialog } from "./r5d-work";
import { r5dService } from "../plugins/r5d";
import { BoardDependencyProgress } from "./board-dependency-progress";
import { BoardActionsMenu, type BoardReorderControls } from "./board-actions-menu";
import type { DependencyAction } from "./bulk-dependency-dialog";
import { IssueSelectionActions } from "./issue-selection-actions";
import { BoardLaneMenu } from "./board-lane-menu";
import { DeadlineBadge } from "./deadline-badge";
import { IssueVote } from "./issue-vote";
import { effectiveDeadlineAt } from "../lib/deadline-time";
import { ClosedTag } from "./lifecycle";
import { FilterTag } from "./filter-tag";
import { tagClickMode, type TagFilterControls, type TagFilterMode } from "../lib/tag-filters";
import { Button } from "./ui/primitives";
import { Tooltip } from "./ui/tooltip";
import { AvatarStack } from "./ui/avatar";
import { ActionMenu } from "./ui/action-menu";
import { useIssueClipboard } from "../lib/use-issue-clipboard";
import { useScrollMemory } from "../lib/use-scroll-memory";
import "./issue-table.css";
import "../pages/board-order.css";
import "./board-groups.css";
import "../pages/board-preferences.css";

export interface BoardViewProps {
  /** Complete ordered placements, including cards excluded by search/filters. */
  settings: BoardSettings;
  /** Filtered candidates, including members of hidden and collapsed lanes. */
  issues: Issue[];
  writableIds: ReadonlySet<string>;
  readOnly: boolean;
  /** Saved views persist collapse/hide; project boards keep local preferences. */
  layoutReadOnly?: boolean;
  /** Issue ACLs can allow issue actions even when a saved view is read-only. */
  issueActionsReadOnly?: boolean;
  busy: boolean;
  /** Non-placement actions (lane management, issue close/reopen, bulk actions). Defaults to `busy`. */
  actionsBusy?: boolean;
  canManageLanes: boolean;
  hiddenLanes: Lane[];
  collapsedLanes: Lane[];
  onCollapsedLanesChange: (lanes: Lane[]) => void;
  onHideLane: (lane: BoardLane) => void;
  onRenameLane: (lane: BoardLane) => void;
  onRemoveLane: (lane: BoardLane) => void;
  onReorderLane: (lane: Lane, target: Lane) => void | Promise<void>;
  onReorderCards: (ids: string[], lane: Lane, beforeIssueId: string | null) => void | Promise<void>;
  /** Order a lane's cards by rank, highest first, including cards that filters
   * or search hide. Omitted: lanes offer no sorting. */
  onSortLane?: (lane: BoardLane) => void | Promise<void>;
  /** Why a lane cannot be sorted now, or undefined when it can. */
  sortLaneBlocker?: (lane: BoardLane) => string | undefined;
  onMoveCards: (ids: string[], lane: Lane) => void | Promise<void>;
  onRemoveCards?: (ids: string[]) => void | Promise<void>;
  canChangeIssueState: (issue: Issue) => boolean;
  onChangeIssueState: (issue: Issue) => void | Promise<void>;
  selection: string[];
  onSelectionChange: (ids: string[]) => void;
  selectionKey?: string;
  selectedId?: string | null;
  controls?: string;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>, issue: Issue) => void;
  onNavigate?: (issue: Issue, source: HTMLAnchorElement) => boolean;
  summary?: ReactNode;
  onCloseIssues?: (ids: string[]) => void;
  onTagIssues?: (ids: string[]) => void;
  onLabelIssues?: (ids: string[]) => void;
  closingIssues?: boolean;
  onCreateParent?: (issues: Issue[]) => void;
  onDependencies?: (ids: string[], mode: DependencyAction) => void;
  dependencyWritableIds?: ReadonlySet<string>;
  emptyNotice?: ReactNode;
  progress?: Record<string, DependencyProgress>;
  /** Permission-filtered body/comment edges, including readable intermediate nodes. */
  dependencyEdges?: readonly BoardDependencyEdge[];
  cardContext?: (issue: Issue) => ReactNode;
  /** Optional adapter-specific lane indicator, shown after the trigger indicator. */
  laneBadge?: (lane: BoardLane) => ReactNode;
  privateBoard?: boolean;
  workspaceBoard?: boolean;
  onLaneDragChange?: (dragging: boolean) => void;
  onCreateIssue?: (lane: BoardLane) => void;
  onAddExistingIssue?: (lane: BoardLane) => void;
  /** Highlights filtered tags; with onToggle, clicking a card's tag toggles that page's filter. */
  tagFilters?: TagFilterControls;
  /** Optional filter/defaults strip merged into the compact board utility bar (Bar 2). */
  filterBar?: ReactNode;
  /** Mobile selection mode toggled from the Display sheet. */
  mobileSelectMode?: boolean;
  onExitMobileSelectMode?: () => void;
}

const NO_DEPENDENCY_EDGES: readonly BoardDependencyEdge[] = [];
const NO_TAG_FILTERS: ReadonlyMap<string, TagFilterMode> = new Map();

/** The phone layout, where select boxes show only while selecting. Keep in step with the 767 px rules in styles.css. */
const PHONE_LAYOUT = "(max-width: 767px)";

/** What keeps its own click inside a card: its select box, its menus and the buttons, links and votes among its rows. */
const CARD_CONTROLS = "input, button, a:not(.issue-link), [popover], [role='menu'], .external-link, .issue-vote";

// Lane drags carry their own type so columns can tell them apart from card drags.
const LANE_DRAG_TYPE = "application/x-threadline-lane";

interface LaneDrag {
  lane: Lane;
  target: Lane | null;
  /** Set after the drag image is captured, so only the board copy is dimmed. */
  lifted: boolean;
}

interface CardDrop {
  lane: Lane;
  targetId: string | null;
  after: boolean;
}

interface BoardCardHandlers {
  dropOnCard: (event: DragEvent<HTMLElement>, issueId: string, lane: Lane, commit: boolean) => void;
  clearCardDrop: (issueId: string) => void;
  onTagFilter?: (tag: string, mode: ReturnType<typeof tagClickMode>) => void;
  selectBoardIssue: (id: string, checked: boolean, range?: boolean) => void;
  /** Whether a click on a card selects it: on a phone, while select boxes show. */
  tapSelects: () => boolean;
  startCardDrag: (event: DragEvent<HTMLElement>, issue: Issue, checked: boolean, cardReadOnly: boolean) => void;
  endCardDrag: () => void;
  getCardReorder: (issueId: string, checked: boolean) => BoardReorderControls;
  onMoveCard: (issueId: string, checked: boolean, lane: Lane) => void;
  onRemoveCard: (issueId: string, checked: boolean) => void;
  onChangeIssueState: (issue: Issue) => void;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>, issue: Issue) => void;
  onLinkWork: (issue: Issue) => void;
  onExternalLinksChange: (id: string, links: readonly import("../../shared/plugins").ExternalLink[] | null) => void;
}

interface BoardCardItemProps {
  issue: Issue;
  lane: Lane;
  checked: boolean;
  selected: boolean;
  selectable: boolean;
  cardReadOnly: boolean;
  saving: boolean;
  actionsBusy: boolean;
  dropPosition: "before" | "after" | null;
  targetCount: number;
  currentLane: Lane | undefined;
  lanes: BoardLane[];
  progress: DependencyProgress | undefined;
  tagModes: ReadonlyMap<string, TagFilterMode>;
  hasTagFilter: boolean;
  canChangeState: boolean;
  hasRemove: boolean;
  showPluginActions: boolean;
  pluginConfig: PluginConfig | null;
  archived: boolean;
  controls: string | undefined;
  cardContext?: (issue: Issue) => ReactNode;
  handlersRef: RefObject<BoardCardHandlers>;
}

const BoardCardItem = memo(function BoardCardItem({
  issue: i,
  lane,
  checked,
  selected,
  selectable,
  cardReadOnly,
  saving,
  actionsBusy,
  dropPosition,
  targetCount,
  currentLane,
  lanes,
  progress,
  tagModes,
  hasTagFilter,
  canChangeState,
  hasRemove,
  showPluginActions,
  pluginConfig,
  archived,
  controls,
  cardContext,
  handlersRef,
}: BoardCardItemProps) {
  const deadlineAt = effectiveDeadlineAt(i);
  const { users } = useWorkspace();
  const tagged = i.taggedUserIds.map((id) => users.find((user) => user.id === id) ?? { id, name: "" });
  const dropClass = dropPosition === "after" ? " card-drop-after" : dropPosition === "before" ? " card-drop-before" : "";
  return (
    <article
      className={`board-card${selected ? " is-selected" : ""}${checked ? " is-bulk-selected" : ""}${i.state === "closed" ? " is-closed" : ""}${dropClass}`}
      onDragOver={(event) => handlersRef.current.dropOnCard(event, i.id, lane, false)}
      onDrop={(event) => handlersRef.current.dropOnCard(event, i.id, lane, true)}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) handlersRef.current.clearCardDrop(i.id);
      }}
      onClickCapture={(event) => {
        if (event.button !== 0 || event.altKey) return;
        const target = event.target as HTMLElement;
        const modified = event.metaKey || event.ctrlKey || event.shiftKey;
        // While selecting on a phone, a tap anywhere on the card selects it, as its box does,
        // instead of opening the issue.
        const tapSelects = !modified && handlersRef.current.tapSelects();
        // Tags sit inside the card link: clicking one filters the board instead of
        // opening the issue, unless a tap selects the card. Shift-click still selects a range.
        const onTagFilter = handlersRef.current.onTagFilter;
        const tag = onTagFilter && !event.shiftKey && !tapSelects ? target.closest<HTMLElement>("[data-filter-tag]") : null;
        if (tag && onTagFilter) {
          event.preventDefault();
          event.stopPropagation();
          onTagFilter(tag.dataset.filterTag!, tagClickMode(event));
          return;
        }
        if (!modified && !tapSelects) return;
        // Checkboxes keep their native toggle; buttons and links, popover and menu items (such as the
        // PR and r5d session menus, portaled out of the card) and votes are not card surfaces.
        if (target.closest(CARD_CONTROLS)) return;
        event.preventDefault();
        event.stopPropagation();
        handlersRef.current.selectBoardIssue(i.id, event.shiftKey || !checked, event.shiftKey);
      }}
      onDragStart={(event) => {
        // Links and selected text must never initiate a card move.
        if (!(event.target as Element).closest(".board-card-handle")) event.preventDefault();
      }}
    >
      {/* Top row: the select box and the key on the left, the card's actions on the right.
          The select box keeps its place while it is hidden, so nothing moves. */}
      <div className="board-card-toolbar">
        <span className="board-card-lead">
          <input type="checkbox" className="board-card-select" aria-label={`Select issue !${i.number}`} checked={checked} disabled={saving || !selectable}
            onClick={(event) => {
              if (event.shiftKey) handlersRef.current.selectBoardIssue(i.id, !checked, true);
            }}
            onChange={(event) => {
              if (!(event.nativeEvent as globalThis.MouseEvent).shiftKey) handlersRef.current.selectBoardIssue(i.id, event.target.checked);
            }} />
        </span>
        <span className="issue-number">!{i.number}</span>
        <span className="board-card-toolbar-spacer" />
        <Tooltip content="Drag to reorder or move issue; use Board actions for keyboard controls"><span
          className="board-card-handle"
          aria-label={`Drag issue !${i.number}`}
          draggable={!saving && !cardReadOnly}
          onDragStart={(event) => handlersRef.current.startCardDrag(event, i, checked, cardReadOnly)}
          onDragEnd={() => handlersRef.current.endCardDrag()}
        ><GripVertical size={16} className="drag-hint" /></span></Tooltip>
        <BoardActionsMenu label={`Board actions for issue !${i.number}`} lanes={lanes} currentLane={currentLane}
          count={targetCount} disabled={saving || cardReadOnly}
          getReorder={() => handlersRef.current.getCardReorder(i.id, checked)}
          issueState={i.state === "draft" ? undefined : i.state} issueStateDisabled={actionsBusy}
          onChangeIssueState={canChangeState ? () => handlersRef.current.onChangeIssueState(i) : undefined}
          pluginActions={showPluginActions && pluginConfig
            ? (menu) => <PluginMenuItems issue={i} config={pluginConfig} {...menu} onLinkWork={() => handlersRef.current.onLinkWork(i)} />
            : undefined}
          onMove={(destination) => handlersRef.current.onMoveCard(i.id, checked, destination)}
          onRemove={hasRemove ? () => handlersRef.current.onRemoveCard(i.id, checked) : undefined} />
      </div>
      <Link
        className="issue-link"
        aria-label={i.title}
        draggable={false}
        data-issue-id={i.id}
        data-issue-hover-card="off"
        to={issuePath(i)}
        onClick={(event) => handlersRef.current.onOpen?.(event, i)}
        aria-current={selected ? "true" : undefined}
        aria-controls={controls}
      >
        <strong>{i.title}</strong>
        <div className="issue-meta">
          {cardContext?.(i)}
          {i.state === "closed" && <ClosedTag closeReason={i.closeReason} />}
          {deadlineAt && <DeadlineBadge at={deadlineAt} />}
          {/* Cards show three tags, plus any filtered tag so a match is always visible. */}
          {i.labels.filter((label, index) => index < 3 || tagModes.has(label)).map((label) => (
            <FilterTag key={label} tag={label} mode={tagModes.get(label)} delegated={hasTagFilter} />
          ))}
        </div>
        <BoardDependencyProgress issueNumber={i.number} progress={progress} />
      </Link>
      <ExternalLinks issue={i} compact onLinksChange={handlersRef.current.onExternalLinksChange} />
      {/* Bottom row: the comment count, then the rank and the people tagged in the issue. */}
      <div className="board-card-footer">
        {!!i.commentCount && <span className="board-card-comments" title={`${i.commentCount} ${i.commentCount === 1 ? "comment" : "comments"}`}>
          <MessageSquare size={14} strokeWidth={1.9} aria-hidden="true" />{i.commentCount}
          <span className="sr-only"> {i.commentCount === 1 ? "comment" : "comments"}</span>
        </span>}
        <span className="board-card-toolbar-spacer" />
        <IssueVote issue={i} className="board-card-vote" archived={archived} />
        <AvatarStack people={tagged} label="Tagged" className="board-card-people" />
      </div>
    </article>
  );
});

/** Presentation and interaction only: adapters own fetching, permissions and persistence. */
export function BoardView({ settings: boardSettings, issues, writableIds, readOnly, layoutReadOnly = false, issueActionsReadOnly = readOnly, busy: saving, actionsBusy,
  canManageLanes, hiddenLanes, collapsedLanes, onCollapsedLanesChange, onHideLane,
  onRenameLane, onRemoveLane, onReorderLane, onReorderCards, onSortLane, sortLaneBlocker, onMoveCards, onRemoveCards,
  canChangeIssueState, onChangeIssueState,
  selection: boardSelection, onSelectionChange, selectionKey, selectedId, controls,
  onOpen, onNavigate, summary, onCloseIssues, onTagIssues, onLabelIssues, closingIssues, emptyNotice, progress = {}, dependencyEdges = NO_DEPENDENCY_EDGES, cardContext, laneBadge,
  privateBoard, workspaceBoard, onLaneDragChange, onCreateParent, onDependencies, dependencyWritableIds, onCreateIssue, onAddExistingIssue, tagFilters, filterBar, mobileSelectMode = false, onExitMobileSelectMode,
}: BoardViewProps) {
  const structuralBusy = actionsBusy ?? saving;
  const rawTagModes = tagFilters?.modes ?? NO_TAG_FILTERS;
  const tagModesKey = rawTagModes.size ? JSON.stringify([...rawTagModes.entries()]) : "";
  const tagModes = useMemo<ReadonlyMap<string, TagFilterMode>>(
    () => (tagModesKey ? new Map(JSON.parse(tagModesKey) as [string, TagFilterMode][]) : NO_TAG_FILTERS),
    [tagModesKey],
  );
  const onTagFilter = tagFilters?.onToggle;
  const { projects } = useWorkspace();
  const archivedProjectIds = useMemo(
    () => new Set(projects.filter((project) => project.archivedAt).map((project) => project.id)),
    [projects],
  );
  // Plugin actions in card menus follow issue permissions, like issue details,
  // not permission to arrange the board.
  const pluginConfig = usePluginConfig();
  const pluginActionsAvailable = hasPluginIssueActions(pluginConfig);
  const [linkingWork, setLinkingWork] = useState<Issue | null>(null);
  const collection = useRef<HTMLDivElement>(null);
  // Back from an issue page (mobile opens issues as pages) returns to the same spot.
  useScrollMemory(collection, "board");
  const [laneDrag, setLaneDrag] = useState<LaneDrag | null>(null);
  const boardAnchor = useRef<string | null>(null);
  const boardRange = useRef<{ key: string; anchor: string; head: string; base: string[] } | null>(null);
  const cardDrag = useRef<string[]>([]);
  const [cardDrop, setCardDrop] = useState<CardDrop | null>(null);
  const updateCardDrop = useCallback((next: CardDrop | null) => {
    setCardDrop((current) =>
      current?.lane === next?.lane && current?.targetId === next?.targetId && current?.after === next?.after
        ? current
        : next,
    );
  }, []);
  const setBoardSelection = (next: string[] | ((current: string[]) => string[])) =>
    onSelectionChange(typeof next === "function" ? next(boardSelection) : next);
  const lanes = useMemo(
    () => orderedLanes(boardSettings.lanes, boardSettings.customLanes, boardSettings.laneLabels),
    [boardSettings.lanes, boardSettings.customLanes, boardSettings.laneLabels],
  );
  const hiddenLaneSet = useMemo(() => new Set(hiddenLanes), [hiddenLanes]);
  const collapsedLaneSet = useMemo(() => new Set(collapsedLanes), [collapsedLanes]);
  const activeLaneSet = useMemo(() => new Set(boardSettings.lanes), [boardSettings.lanes]);
  const shownLanes = useMemo(
    () => lanes.filter((lane) => !hiddenLaneSet.has(lane.value)),
    [lanes, hiddenLaneSet],
  );
  const canReorderLanes = shownLanes.length > 1 && !structuralBusy && canManageLanes;
  const dragFrom = laneDrag ? shownLanes.findIndex((lane) => lane.value === laneDrag.lane) : -1;
  const placements = useMemo(
    () => new Map(boardSettings.cards.map((card) => [card.issueId, card.lane])),
    [boardSettings.cards],
  );
  const issueById = useMemo(
    () => new Map(issues.map((issue) => [issue.id, issue])),
    [issues],
  );
  const candidateKey = useMemo(() => JSON.stringify(issues.map((issue) => issue.id)), [issues]);
  const laneGroups = useMemo(() => {
    const candidates = new Set<string>(JSON.parse(candidateKey));
    return boardIssueGroups(boardSettings.cards.filter(card => candidates.has(card.issueId)), dependencyEdges);
  }, [boardSettings.cards, candidateKey, dependencyEdges]);
  const visibleBoardCards = useMemo(
    () => [...laneGroups.values()].flat(2).filter((card) => issueById.has(card.issueId)
      && activeLaneSet.has(card.lane) && !hiddenLaneSet.has(card.lane) && !collapsedLaneSet.has(card.lane)),
    [laneGroups, issueById, activeLaneSet, hiddenLaneSet, collapsedLaneSet],
  );
  const visibleBoardIdSet = useMemo(() => new Set(visibleBoardCards.map((card) => card.issueId)), [visibleBoardCards]);
  const visibleBoardKey = useMemo(() => JSON.stringify(visibleBoardCards.map((card) => card.issueId)), [visibleBoardCards]);
  useEffect(() => {
    onLaneDragChange?.(!!laneDrag);
  }, [!!laneDrag, onLaneDragChange]);
  // Reading/copying cards never requires board or issue write access.
  const selectableIds = useMemo(() => new Set(issues.map((issue) => issue.id)), [issues]);
  const selectableKey = candidateKey;
  const previousSelectionKey = useRef(selectionKey);
  useEffect(() => {
    const reset = previousSelectionKey.current !== selectionKey;
    previousSelectionKey.current = selectionKey;
    const visible = new Set<string>(JSON.parse(visibleBoardKey));
    boardRange.current = null;
    if (reset || cardDrag.current.some((id) => !visible.has(id))) {
      cardDrag.current = [];
      setCardDrop(null);
    }
    const next = reset ? [] : boardSelection.filter((id) => visible.has(id) && selectableIds.has(id));
    if (next.length !== boardSelection.length) setBoardSelection(next);
    if (reset || boardAnchor.current && !visible.has(boardAnchor.current)) boardAnchor.current = null;
  }, [selectionKey, visibleBoardKey, selectableKey]);
  useEffect(() => {
    if (!boardSelection.length) { boardAnchor.current = null; boardRange.current = null; }
  }, [boardSelection.length]);
  function reorderCards(ids: string[], lane: Lane, beforeIssueId: string | null) {
    if (saving || readOnly) return;
    // Never silently move part of a frame/selection after permissions or filters change.
    if (!ids.length || ids.some(id => !writableIds.has(id) || !visibleBoardIdSet.has(id))
      || !activeLaneSet.has(lane)) return;
    boardRange.current = null;
    return onReorderCards(ids, lane, beforeIssueId);
  }
  function changeBoard(ids: string[], lane: Lane) {
    if (saving || readOnly) return;
    boardRange.current = null;
    return onMoveCards(ids, lane);
  }
  function removeCards(ids: string[]) {
    if (saving || readOnly) return;
    boardRange.current = null;
    return onRemoveCards?.(ids);
  }
  async function reorderLane(lane: Lane, target: Lane) {
    if (structuralBusy || !canManageLanes || lane === target) return;
    await onReorderLane(lane, target);
  }
  function focusLane(lane: Lane) {
    collection.current?.querySelector<HTMLButtonElement>(`[data-lane="${CSS.escape(lane)}"] .board-lane-menu-trigger`)?.focus({ preventScroll: true });
  }
  function containingGroup(ids: string[]) {
    const lane = placements.get(ids[0]!);
    return (laneGroups.get(lane!) ?? []).find(group => group.length > ids.length && ids.every(id => group.some(card => card.issueId === id)));
  }
  function reorderWithinGroup(group: typeof visibleBoardCards, ids: string[], beforeIssueId: string | null) {
    const remaining = group.filter(card => !ids.includes(card.issueId)).map(card => card.issueId);
    const at = beforeIssueId === null ? remaining.length : remaining.indexOf(beforeIssueId);
    if (at < 0) return;
    remaining.splice(at, 0, ...group.filter(card => ids.includes(card.issueId)).map(card => card.issueId));
    if (remaining.every((id, index) => id === group[index]!.issueId)) return;
    // Materialize this frame only when explicitly reordering its contents. A
    // one-card storage move cannot keep an interleaved frame in the same place.
    // Anchor to the raw first occurrence, not a filtered-slot overlay: a hidden
    // card after the visual frame may precede its first member in storage.
    const fullLane = boardSettings.cards.filter(card => card.lane === group[0]!.lane);
    const first = fullLane.findIndex(card => card.issueId === group[0]!.issueId);
    const members = new Set(group.map(card => card.issueId));
    const next = fullLane.slice(first + 1).find(card => !members.has(card.issueId));
    return reorderCards(remaining, group[0]!.lane, next?.issueId ?? null);
  }
  function reorderActions(ids: string[]) {
    const ownGroup = containingGroup(ids);
    const destination = (action: BoardOrderAction) => {
      if (ownGroup) {
        if (ownGroup.some(card => !writableIds.has(card.issueId))) return;
        return boardOrderTarget(ownGroup, ids, action);
      }
      const target = boardOrderTarget(visibleBoardCards, ids, action);
      if (!target || action === "bottom") return target;
      const laneCards = visibleBoardCards.filter(card => card.lane === target.lane);
      const selected = laneCards.filter(card => ids.includes(card.issueId));
      const neighbor = action === "down"
        ? laneCards[laneCards.indexOf(selected.at(-1)!) + 1]
        : action === "up" ? laneCards[laneCards.indexOf(selected[0]!) - 1] : laneCards[0];
      const group = laneGroups.get(target.lane)?.find(group => group.some(card => card.issueId === neighbor?.issueId));
      // An unrelated card cannot occupy the middle of a frame. Move past the
      // entire neighboring frame, while members can still reorder within it.
      if (action === "down" && neighbor) {
        const last = group && !group.some(card => ids.includes(card.issueId)) ? group.at(-1)!.issueId : neighbor.issueId;
        target.beforeIssueId = boardDropAnchor(group && group.length > 1 ? visibleBoardCards : boardSettings.cards, ids, target.lane, last, true) ?? null;
      } else if (group && group.length > 1 && !group.some(card => ids.includes(card.issueId))) {
        target.beforeIssueId = group[0]!.issueId;
      }
      return target;
    };
    const destinations = {
      up: destination("up"), down: destination("down"),
      top: destination("top"), bottom: destination("bottom"),
    };
    return {
      orderContext: ownGroup ? "group" as const : "lane" as const,
      reorderAvailable: { up: !!destinations.up, down: !!destinations.down, top: !!destinations.top, bottom: !!destinations.bottom },
      onReorder: (action: BoardOrderAction) => {
        const target = destinations[action];
        if (target) {
          if (ownGroup) void reorderWithinGroup(ownGroup, ids, target.beforeIssueId);
          else void reorderCards(boardOrder.filter(id => ids.includes(id)), target.lane, target.beforeIssueId);
        }
      },
    };
  }
  const boardColumns = useMemo(
    () => shownLanes.map((lane) => collapsedLaneSet.has(lane.value) ? [] : (laneGroups.get(lane.value) ?? []).flat().map(card => card.issueId)),
    [shownLanes, collapsedLaneSet, laneGroups],
  );
  const boardOrder = useMemo(() => boardColumns.flat(), [boardColumns]);
  const boardOrderKey = useMemo(() => JSON.stringify([selectionKey, boardSettings.lanes, boardColumns]), [selectionKey, boardSettings.lanes, boardColumns]);
  const writableBoardOrder = useMemo(() => boardOrder.filter(id => selectableIds.has(id)), [boardOrder, selectableIds]);
  const boardSelectionSet = useMemo(() => new Set(boardSelection), [boardSelection]);
  const selectedBoard = useMemo(() => writableBoardOrder.filter(id => boardSelectionSet.has(id)), [writableBoardOrder, boardSelectionSet]);
  const selectedBoardSet = useMemo(() => new Set(selectedBoard), [selectedBoard]);
  const selectedHasUnwritable = useMemo(() => selectedBoard.some((id) => !writableIds.has(id)), [selectedBoard, writableIds]);
  const selectedSingleLane = useMemo(
    () => selectedBoard.length > 0 && selectedBoard.every((id) => placements.get(id) === placements.get(selectedBoard[0]!))
      ? placements.get(selectedBoard[0]!)
      : undefined,
    [selectedBoard, placements],
  );
  const selectedIssues = useMemo(
    () => selectedBoard.flatMap((id) => issueById.get(id) ?? []),
    [selectedBoard, issueById],
  );
  const clipboardLanes = useMemo(() => {
    const laneByValue = new Map(lanes.map((lane) => [lane.value, lane]));
    const result = new Map<string, BoardLane>();
    for (const card of boardSettings.cards) {
      const lane = laneByValue.get(card.lane);
      if (lane) result.set(card.issueId, lane);
    }
    return result;
  }, [boardSettings.cards, lanes]);
  const clipboard = useIssueClipboard(collection, selectedIssues, clipboardLanes);
  function selectBoardIssue(id: string, checked: boolean, range = false) {
    if (saving) return;
    boardRange.current = null;
    const anchor = boardAnchor.current ? boardOrder.indexOf(boardAnchor.current) : -1;
    const index = boardOrder.indexOf(id);
    const targets = (range && anchor >= 0 ? boardOrder.slice(Math.min(anchor, index), Math.max(anchor, index) + 1) : [id]).filter(id => selectableIds.has(id));
    setBoardSelection((current) => checked ? [...new Set([...current, ...targets])] : current.filter((item) => !targets.includes(item)));
    if (!range || anchor < 0) boardAnchor.current = id;
  }
  function boardKeyboardNavigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key) || event.altKey || saving) return;
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey || event.shiftKey && !selectableIds.size) return;
    const target = event.target as HTMLElement;
    // Menus, lane controls, filters, and the detail editor keep their own keys.
    if (!target.matches('a.issue-link, .board-card-toolbar input[type="checkbox"]')) return;
    const card = target.closest(".board-card");
    const source = card?.querySelector<HTMLAnchorElement>("a[data-issue-id]")?.dataset.issueId;
    if (!source) return;
    const next = boardArrowTarget(boardColumns, source, event.key as BoardArrow, event.metaKey || event.ctrlKey);
    if (!next) return;
    event.preventDefault();
    const nextLink = collection.current?.querySelector<HTMLAnchorElement>(`.board-card a[data-issue-id="${CSS.escape(next)}"]`);
    if (!nextLink) return;
    if (event.shiftKey) {
      if (!boardRange.current || boardRange.current.key !== boardOrderKey || boardRange.current.head !== source) {
        boardRange.current = { key: boardOrderKey, anchor: source, head: source, base: [...selectedBoard] };
      }
      const range = boardRange.current;
      range.head = next;
      boardAnchor.current = range.anchor;
      setBoardSelection([...new Set([...range.base, ...boardSelectionRange(boardColumns, range.anchor, next)])].filter(id => selectableIds.has(id)));
    } else {
      if (next === source) return;
      const issue = issueById.get(next);
      if (!issue || onNavigate?.(issue, nextLink) === false) return;
      boardRange.current = null;
      boardAnchor.current = next;
    }
    nextLink.focus();
  }
  function selectLane(ids: string[], checked: boolean) {
    if (saving) return;
    ids = ids.filter(id => selectableIds.has(id));
    boardRange.current = null;
    boardAnchor.current = null;
    setBoardSelection((current) => checked ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)));
  }
  function dropOnCards(event: DragEvent<HTMLElement>, targets: string[], lane: Lane, commit: boolean) {
    if (laneDrag || !cardDrag.current.length || saving || readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    const ownGroup = containingGroup(cardDrag.current);
    if (targets.some(id => cardDrag.current.includes(id))
      || ownGroup?.[0]?.lane === lane && !targets.some(id => ownGroup.some(card => card.issueId === id))) {
      updateCardDrop(null); return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY >= box.top + box.height / 2;
    const group = laneGroups.get(lane)?.find(group => group.some(card => card.issueId === targets[0]));
    if (group && !group.some(card => cardDrag.current.includes(card.issueId))) targets = group.map(card => card.issueId);
    const targetId = targets[after ? targets.length - 1 : 0]!;
    if (!commit) {
      event.dataTransfer.dropEffect = "move";
      updateCardDrop({ lane, targetId, after });
      return;
    }
    const ids = [...cardDrag.current];
    const internal = ownGroup?.[0]?.lane === lane && ownGroup.some(card => card.issueId === targetId);
    const before = boardDropAnchor(internal ? ownGroup : group && group.length > 1 ? visibleBoardCards : boardSettings.cards, ids, lane, targetId, after);
    cardDrag.current = [];
    updateCardDrop(null);
    if (before !== undefined) {
      if (internal) void reorderWithinGroup(ownGroup, ids, before);
      else void reorderCards(ids, lane, before);
    }
  }
  const cardHandlersRef = useRef<BoardCardHandlers>(null!);
  cardHandlersRef.current = {
    dropOnCard: (event, issueId, lane, commit) => dropOnCards(event, [issueId], lane, commit),
    clearCardDrop: (issueId) => setCardDrop((current) => current?.targetId === issueId ? null : current),
    onTagFilter,
    selectBoardIssue,
    tapSelects: () => (mobileSelectMode || selectedBoard.length > 0) && window.matchMedia(PHONE_LAYOUT).matches,
    startCardDrag: (event, i, checked, cardReadOnly) => {
      if (saving || cardReadOnly) { event.preventDefault(); return; }
      const targets = checked ? selectedBoard : [i.id];
      cardDrag.current = [...targets];
      updateCardDrop(null);
      event.dataTransfer.setData("text/plain", i.id);
      event.dataTransfer.effectAllowed = "move";
      const card = event.currentTarget.closest<HTMLElement>(".board-card");
      if (card) {
        const box = card.getBoundingClientRect();
        event.dataTransfer.setDragImage(card, event.clientX - box.left, event.clientY - box.top);
      }
    },
    endCardDrag: () => { cardDrag.current = []; updateCardDrop(null); },
    getCardReorder: (issueId, checked) => reorderActions(checked ? selectedBoard : [issueId]),
    onMoveCard: (issueId, checked, lane) => void changeBoard(checked ? selectedBoard : [issueId], lane),
    onRemoveCard: (issueId, checked) => void removeCards(checked ? selectedBoard : [issueId]),
    onChangeIssueState: (issue) => void onChangeIssueState(issue),
    onOpen,
    onLinkWork: setLinkingWork,
    onExternalLinksChange: clipboard.onExternalLinksChange,
  };
  function issueCard(i: Issue) {
    const lane = placements.get(i.id)!;
    const checked = selectedBoardSet.has(i.id);
    const cardReadOnly = readOnly || !writableIds.has(i.id) || (checked && selectedHasUnwritable);
    const currentLane = checked ? selectedSingleLane : lane;
    const dropPosition = cardDrop?.targetId === i.id ? (cardDrop.after ? "after" : "before") : null;
    return (
      <BoardCardItem
        key={i.id}
        issue={i}
        lane={lane}
        checked={checked}
        selected={selectedId === i.id}
        selectable={selectableIds.has(i.id)}
        cardReadOnly={cardReadOnly}
        saving={!!saving}
        actionsBusy={!!structuralBusy}
        dropPosition={dropPosition}
        targetCount={checked ? selectedBoard.length : 1}
        currentLane={currentLane}
        lanes={lanes}
        progress={progress[i.id]}
        tagModes={tagModes}
        hasTagFilter={!!onTagFilter}
        canChangeState={canChangeIssueState(i)}
        hasRemove={!!onRemoveCards}
        showPluginActions={pluginActionsAvailable && mayUsePluginActions(i, projects)}
        pluginConfig={pluginConfig}
        archived={!!i.projectId && archivedProjectIds.has(i.projectId)}
        controls={controls}
        cardContext={cardContext}
        handlersRef={cardHandlersRef}
      />
    );
  }
  function issueGroup(ids: string[], lane: BoardLane) {
    if (ids.length === 1) return issueCard(issueById.get(ids[0]!)!);
    const first = issueById.get(ids[0]!)!;
    const label = `Related group containing issue !${first.number}`;
    const disabled = saving || readOnly || ids.some(id => !writableIds.has(id));
    return <div key={ids[0]} className="board-issue-group" role="group" aria-label={`${label}, ${ids.length} issues`}
      onDragOver={event => dropOnCards(event, ids, lane.value, false)}
      onDrop={event => dropOnCards(event, ids, lane.value, true)}>
      <div className="board-group-heading">
        <Tooltip content="Drag this frame to move its visible issues; use Group actions for keyboard controls"><span
          className="board-group-handle" draggable={!disabled} aria-label={`Drag ${label.toLowerCase()}`}
          onDragStart={event => {
            event.stopPropagation();
            if (disabled) { event.preventDefault(); return; }
            // Group moves are independent of any unrelated selected cards.
            cardDrag.current = [...ids];
            updateCardDrop(null);
            event.dataTransfer.setData("text/plain", ids.join(","));
            event.dataTransfer.effectAllowed = "move";
            const frame = event.currentTarget.closest<HTMLElement>(".board-issue-group")!;
            const box = frame.getBoundingClientRect();
            event.dataTransfer.setDragImage(frame, event.clientX - box.left, event.clientY - box.top);
          }}
          onDragEnd={() => { cardDrag.current = []; updateCardDrop(null); }}>
          <GripVertical size={14} aria-hidden="true" /><span>Related issues</span><span className="board-group-count">{ids.length}</span>
        </span></Tooltip>
        <BoardActionsMenu label={`Group actions for issue !${first.number}`} lanes={lanes} currentLane={lane.value}
          count={ids.length} disabled={disabled} getReorder={() => reorderActions(ids)}
          onMove={destination => void reorderCards(ids, destination, null)} />
      </div>
      {ids.map(id => issueCard(issueById.get(id)!))}
    </div>;
  }
  return (
          <>
            {filterBar && <div className="workspace-subbar">
              <div className="workspace-subbar-left">{filterBar}</div>
              {summary && <div className="workspace-subbar-right">{summary}</div>}
            </div>}
            {!filterBar && summary && <div className="workspace-subbar">
              <div className="workspace-subbar-right">{summary}</div>
            </div>}
            {/* Kept for the whole select mode, so selecting the first card or clearing the last never moves the board. */}
            {mobileSelectMode && <div className="mobile-select-bar" role="status">
              <span>{selectedBoard.length ? `${selectedBoard.length} selected` : "Tap issues to select"}</span>
              <div className="mobile-select-bar-actions">
                <Button type="button" variant="ghost" disabled={!!saving || !writableBoardOrder.length}
                  onClick={() => { boardRange.current = null; boardAnchor.current = null; setBoardSelection(writableBoardOrder); }}>
                  Select all
                </Button>
                {onExitMobileSelectMode && <Button type="button" variant="secondary" onClick={onExitMobileSelectMode}>Done</Button>}
              </div>
            </div>}
            <IssueSelectionActions className="issue-board-actions" label="Selected board issue actions" toolbarRef={clipboard.toolbar} onCopy={() => void clipboard.copy()}
              issues={selectedIssues} writableIds={writableIds}
              busy={!!structuralBusy} closing={closingIssues} readOnly={issueActionsReadOnly}
              onClose={onCloseIssues} onMention={onTagIssues} onTag={onLabelIssues}
              onDependencies={onDependencies} dependencyWritableIds={dependencyWritableIds}
              onCreateParent={onCreateParent ? () => onCreateParent(selectedIssues) : undefined}
              onClear={() => { setBoardSelection([]); boardAnchor.current = null; boardRange.current = null; onExitMobileSelectMode?.(); }}>
              <BoardActionsMenu label="Move selected issues to lane" text="Move lane" buttonVariant="ghost" count={selectedBoard.length} lanes={lanes}
                currentLane={selectedSingleLane}
                getReorder={() => reorderActions(selectedBoard)}
                disabled={!!saving || readOnly || selectedHasUnwritable} onMove={(lane) => void changeBoard(selectedBoard, lane)} onRemove={onRemoveCards ? () => void removeCards(selectedBoard) : undefined} />
            </IssueSelectionActions>
            {clipboard.feedback}
            {emptyNotice}
            <p className="sr-only" id="board-keyboard-help">
              Use arrow keys to open adjacent issues; on desktop, details open in the sidebar while the card stays focused. Hold Shift to extend or shrink a selection; Cmd or Ctrl plus Shift and Up or Down selects to the start or end of the current lane. Left and Right extend across lanes. Lane checkboxes select only issues visible in the current search. Press Cmd+C or Ctrl+C to copy selected issues as Markdown.
              {onTagFilter && " Click a tag on a card to filter the board by it, or hold Cmd or Ctrl to exclude it; the filter bar offers the same Tags filters from the keyboard."}{" "}
              Drag issues by their handle before or after another issue, or to the end of a lane. Use each issue’s board actions menu to move up, down, to the top or bottom. Drag a selected issue’s handle to move the selection.
              Related ancestors and descendants in a lane share a frame. Drag its Related issues heading or use Group actions to move all visible members; each card’s own handle still moves that card or its selection.
              Drag a lane by its heading to reorder lanes, or use its lane actions menu. {workspaceBoard ? "Collapse and hide affect everyone in this workspace board" : "Collapse and hide affect only your view"}; restore hidden lanes using Manage lanes.
              {onSortLane && " Upvote or downvote an issue with the arrows on its card, and choose Sort by rank in a lane's actions menu to put its highest-ranked issues first."}
            </p>
            <div
              className={`board${selectedBoard.length > 0 ? " has-selection" : ""}${mobileSelectMode ? " is-mobile-selecting" : ""}`}
              ref={collection}
              onKeyDown={boardKeyboardNavigate}
              aria-describedby="board-keyboard-help"
              style={{
                "--board-lanes": shownLanes.length,
                "--board-template": shownLanes.map((lane) => collapsedLanes.includes(lane.value) ? "34px" : "minmax(272px, 1fr)").join(" ") || "none",
                "--board-mobile-template": shownLanes.map((lane) => collapsedLanes.includes(lane.value) ? "36px" : "min(304px, 82vw)").join(" ") || "none",
              } as CSSProperties}
            >
              {shownLanes.map((s, index) => {
                const collapsed = collapsedLanes.includes(s.value);
                const contentId = `board-lane-${s.value}`;
                const drop =
                  laneDrag?.target === s.value && dragFrom >= 0 && dragFrom !== index
                    ? index < dragFrom
                      ? " lane-drop-before"
                      : " lane-drop-after"
                    : "";
                const groups = laneGroups.get(s.value) ?? [];
                const cards = groups.flat().map(card => issueById.get(card.issueId)!);
                const writableCards = cards.filter(issue => selectableIds.has(issue.id));
                return (
                  <section
                    className={`board-column${collapsed ? " is-collapsed" : ""}${laneDrag?.lifted && laneDrag.lane === s.value ? " is-lane-dragging" : ""}${drop}${cardDrop?.lane === s.value && cardDrop.targetId === null ? " card-drop-end" : ""}`}
                    key={s.value}
                    data-lane={s.value}
                    onDragOver={(e) => {
                      if ((laneDrag ? structuralBusy : saving) || readOnly || (!laneDrag && !cardDrag.current.length)) return;
                      e.preventDefault();
                      if (!laneDrag) updateCardDrop({ lane: s.value, targetId: null, after: true });
                      e.dataTransfer.dropEffect = "move";
                      if (laneDrag)
                        setLaneDrag((current) =>
                          current &&
                          (current.target !== s.value || !current.lifted)
                            ? { ...current, target: s.value, lifted: true }
                            : current,
                        );
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setCardDrop((current) => current?.lane === s.value ? null : current);
                      if (
                        !laneDrag ||
                        e.currentTarget.contains(e.relatedTarget as Node | null)
                      )
                        return;
                      setLaneDrag((current) =>
                        current?.target === s.value
                          ? { ...current, target: null }
                          : current,
                      );
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (laneDrag) {
                        setLaneDrag(null);
                        void reorderLane(laneDrag.lane, s.value);
                        return;
                      }
                      const ids = [...cardDrag.current];
                      cardDrag.current = [];
                      updateCardDrop(null);
                      if (ids.length) {
                        const ownGroup = containingGroup(ids);
                        if (ownGroup?.[0]?.lane === s.value) void reorderWithinGroup(ownGroup, ids, null);
                        else void reorderCards(ids, s.value, null);
                      }
                    }}
                  >
                    <div className="board-lane-heading">
                    <span className="board-lane-indicator">
                      <span className={`lane-dot ${s.value}`} data-lane={s.value} data-lane-label={s.label.toLowerCase()} aria-hidden="true" />
                      <Tooltip content={`Select all visible issues in ${s.label}`}><input
                        className="board-lane-select"
                        type="checkbox"
                        aria-label={`Select all visible issues in ${s.label}`}
                        checked={writableCards.length > 0 && writableCards.every((issue) => selectedBoardSet.has(issue.id))}
                        ref={(element) => { if (element) element.indeterminate = writableCards.some((issue) => selectedBoardSet.has(issue.id)) && !writableCards.every((issue) => selectedBoardSet.has(issue.id)); }}
                        disabled={!!saving || collapsed || !writableCards.length}
                        onChange={(event) => selectLane(cards.map((issue) => issue.id), event.target.checked)}
                      /></Tooltip>
                    </span>
                    <Tooltip content={canReorderLanes ? "Drag to reorder lanes" : undefined}><h2
                      draggable={canReorderLanes}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData(LANE_DRAG_TYPE, s.value);
                        const column = e.currentTarget.closest(".board-column");
                        if (column) {
                          const box = column.getBoundingClientRect();
                          e.dataTransfer.setDragImage(
                            column,
                            e.clientX - box.left,
                            e.clientY - box.top,
                          );
                        }
                        setLaneDrag({ lane: s.value, target: null, lifted: false });
                      }}
                      onDragEnd={() => setLaneDrag(null)}
                    >
                      <span className="lane-name">{s.label}</span>
                      <span className="count">{cards.length}</span>
                      {lanes.length > 1 && canManageLanes && (
                        <GripVertical size={12} className="lane-grip" />
                      )}
                      {!!boardSettings.laneTriggers?.[s.value]?.length && <Tooltip content={`${boardSettings.laneTriggers[s.value].length} ordered trigger actions. Moving into this lane changes real issues using your access.`}>
                        <span tabIndex={0} className="lane-trigger-badge" aria-label={`${boardSettings.laneTriggers[s.value].length} trigger actions in ${s.label}`}><Zap size={12} aria-hidden="true" /></span>
                      </Tooltip>}
                      {laneBadge?.(s)}
                    </h2></Tooltip>
                    {(onCreateIssue || onAddExistingIssue) && <ActionMenu
                      label={`Add issue to ${s.label}`}
                      triggerClassName="board-lane-add-trigger"
                      triggerIcon={<Plus size={14} strokeWidth={1.9} aria-hidden="true" />}
                      disabled={!!structuralBusy || !!laneDrag}
                      items={[
                        { id: "create", label: "Create issue", disabled: !onCreateIssue, onSelect: () => onCreateIssue?.(s) },
                        { id: "existing", label: "Existing issue", disabled: !onAddExistingIssue, onSelect: () => onAddExistingIssue?.(s) },
                      ]}
                    />}
                    <BoardLaneMenu privateBoard={privateBoard} workspaceBoard={workspaceBoard} lane={s} collapsed={collapsed} disabled={!!structuralBusy || !!laneDrag} readOnly={!canManageLanes} layoutReadOnly={layoutReadOnly}
                      canRemove={lanes.length > 1} canMoveLeft={index > 0} canMoveRight={index < shownLanes.length - 1}
                      onSortByRank={onSortLane ? () => void onSortLane(s) : undefined} sortBlocker={sortLaneBlocker?.(s)}
                      onCollapse={() => onCollapsedLanesChange(collapsed ? collapsedLanes.filter((lane) => lane !== s.value) : [...collapsedLanes, s.value])}
                      onHide={() => onHideLane(s)}
                      onRename={() => onRenameLane(s)}
                      onRemove={() => onRemoveLane(s)}
                      onMove={(direction) => {
                        const target = shownLanes[index + (direction === "left" ? -1 : 1)];
                        if (target) void reorderLane(s.value, target.value).then(() => requestAnimationFrame(() => focusLane(s.value)));
                      }} />
                    </div>
                    <div id={contentId} hidden={collapsed} className="board-lane-cards">
                      {groups.map(group => issueGroup(group.map(card => card.issueId), s))}
                      {!cards.length && <p className="column-empty">No issues here yet</p>}
                    </div>
                    {collapsed && <span className="sr-only">{cards.length} matching issue{cards.length === 1 ? "" : "s"} · collapsed</span>}
                  </section>
                );
              })}
            </div>
            {/* Outside the cards, so the dialog outlives a card that re-renders into a group. */}
            {linkingWork && <R5dLinkWorkDialog key={linkingWork.id} issueId={linkingWork.id} issueNumber={linkingWork.number}
              service={r5dService(pluginConfig?.plugins.find((plugin) => plugin.id === "r5d"))}
              open onOpenChange={(open) => { if (!open) setLinkingWork(null); }}
              onCloseAutoFocus={(event) => {
                // Back to the card's ⋮ button, found again in case the card re-rendered meanwhile.
                event.preventDefault();
                collection.current?.querySelector(`.board-card a[data-issue-id="${CSS.escape(linkingWork.id)}"]`)
                  ?.closest(".board-card")?.querySelector<HTMLButtonElement>('.board-card-toolbar [aria-haspopup="menu"]')?.focus({ preventScroll: true });
              }} />}
          </>
  );
}
