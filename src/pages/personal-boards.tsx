import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Link2, ListFilter, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import type { ViewSummary } from "../../shared/views";
import { ViewActionsMenu, ViewVisibility } from "../components/view-actions";
import { LANES, type BoardLane, type BoardProjectMove, type BoardSettings, type Issue } from "../../shared/types";
import { moveLaneTo, orderedLanes } from "../../shared/board";
import { boardProjectSyncs, mirroredLanes } from "../../shared/board-project-sync";
import { sortLaneByRank } from "../../shared/issue-rank";
import { canCreateIssues } from "../../shared/access";
import { BulkDependencyDialog, type DependencyAction } from "../components/bulk-dependency-dialog";
import { CreateIssueDialog } from "../components/create-issue-dialog";
import { isLaneName } from "../../shared/lane-names";
import { api, message } from "../lib/api";
import {
  useWorkspace,
  useWorkspaceDraftGuard,
  canCreateInWorkspace,
  issuePath,
  workspacePath,
} from "../lib/workspace";
import {
  matchesIssueFilters,
} from "../lib/issue-filters";
import { tagFilterControls } from "../lib/tag-filters";
import { boardLaneOptions, issueBoardLanes } from "../lib/issue-board-lanes";
import {
  boardConfig,
  personalBoardCards,
  movePersonalCards,
  configurePersonalLanes,
  removePersonalLane,
  SavedBoardSaveQueue,
  type SavedBoard,
  type PersonalBoardConfig,
  type SaveState,
} from "../lib/personal-boards";
import {
  FilterBuilder,
  type FilterFieldDefinition,
} from "../components/filter-builder";
import {
  Button,
  ErrorNotice,
  Loading,
} from "../components/ui/primitives";
import { useIssuePreview } from "../lib/use-issue-preview";
import { useIssueRankUpdates, withIssueRank } from "../lib/issue-votes";
import { useBoardIssueState } from "../lib/use-board-issue-state";
import { useBoardDependencyEdges } from "../lib/use-board-dependency-edges";
import { issueTags } from "../lib/issue-tags";
import { IssueCollectionDetails } from "../components/issue-collection-details";
import { IssueProjectLabel } from "../components/issue-project-label";
import { IssueDetails } from "./detail";
import { BoardView } from "../components/board-view";
import { AddIssuesToBoardDialog } from "../components/board-add-issues";
import { BoardLaneDialog } from "../components/board-lane-menu";
import { BoardLaneSettingsDialog } from "../components/board-settings";
import { Tooltip } from "../components/ui/tooltip";
import { useNotification } from "../components/ui/snackbar";
import { CollectionDisplayContent, CollectionDisplayMenu } from "../components/collection-display-menu";
import { BottomSheet } from "../components/ui/bottom-sheet";
import { MobileNavTrigger } from "../lib/navigation";
import { projectLaneName, projectMoveNotice } from "../lib/board-project-moves";
import "./personal-boards.css";

const renderCardProjectLabel = (issue: Issue) => <IssueProjectLabel issue={issue} />;

const scoped = (slug: string): RequestInit => ({
  headers: { "X-Workspace-Slug": slug },
});
export function SavedBoardPage({ view, onViewChanged }: { view: ViewSummary; onViewChanged: (view: ViewSummary) => void }) {
  const { workspace } = useWorkspace();
  return workspace ? <SavedBoardView key={`${workspace.id}:${view.id}`} slug={workspace.slug} view={view} onViewChanged={onViewChanged} /> : <p>Select a workspace.</p>;
}
function SavedBoardView({ slug, view, onViewChanged }: {
  slug: string; view: ViewSummary; onViewChanged: (view: ViewSummary) => void;
}) {
  const shared = view.visibility === "workspace";
  const readOnly = view.access !== "write";
  const endpoint = `/api/views/${encodeURIComponent(view.id)}/board`;
  const { users, projects, workspace, refresh } = useWorkspace();
  const canCreateParent = canCreateInWorkspace(workspace) || projects.some(project => canCreateIssues(project.access) && !project.archivedAt);
  const [creating, setCreating] = useState<{ body?: string; lane?: BoardLane } | null>(null);
  const [dependencyDialog, setDependencyDialog] = useState<{ issues: Issue[]; mode: DependencyAction } | null>(null);
  const viewingCreatedIssue = useRef(false);
  const [placementError, setPlacementError] = useState("");
  const navigate = useNavigate();
  const [board, setBoard] = useState<SavedBoard | null>(null);
  const current = useRef<SavedBoard | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  // Votes on cards or in the detail panel update the loaded ranks.
  useIssueRankUpdates((issueId, rank) => setIssues((current) => withIssueRank(current, issueId, rank)));
  const [issueRefreshRevision, setIssueRefreshRevision] = useState(0);
  const [relationshipRevision, setRelationshipRevision] = useState(0);
  const cardMembershipKey = JSON.stringify(board?.cards.map(card => card.issueId).sort());
  const viewSettings = useMemo(() => board ? { ...board, cards: personalBoardCards(board) } : null, [board]);
  // Keep this hook above the loading return; both private and shared views use it.
  const dependencyEdges = useBoardDependencyEdges(slug, !!board, cardMembershipKey,
    relationshipRevision, issues);
  const preview = useIssuePreview({
    issues,
    blocked: () => cardLifecycle.running.current,
  });
  const { collection, selectedId } = preview;
  const [projectBoards, setProjectBoards] = useState<
    Record<string, BoardSettings>
  >({});
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState<{ lane?: BoardLane } | null>(null);
  const [laneDialog, setLaneDialog] = useState<{ lane: BoardLane; kind: "rename" | "remove" } | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileDisplayOpen, setMobileDisplayOpen] = useState(false);
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mobileSearchOpen) mobileSearchInputRef.current?.focus();
  }, [mobileSearchOpen]);
  const manageLanesTrigger = useRef<HTMLButtonElement>(null);
  const cardLifecycle = useBoardIssueState({
    blocked: () => saveState !== "saved" || !!queue.current?.pending,
    beforeChange: (issue) => {
      if (selectedId === issue.id) {
        if (!preview.canLeaveDetails()) return false;
        preview.dismissDetails();
      }
      return true;
    },
    onChanged: (updated) => setIssues(items => items.map(issue => issue.id === updated.id ? updated : issue)),
    onError: setError,
  });
  const queue = useRef<SavedBoardSaveQueue | null>(null);
  const alive = useRef(true);
  const issueRefreshGeneration = useRef(0);
  const lastPatchMovedProject = useRef(false);
  const notify = useNotification();
  // Latest names for reporting the server's best-effort project-board moves.
  const moveContext = useRef({ issues, projects, boards: projectBoards });
  moveContext.current = { issues, projects, boards: projectBoards };
  useWorkspaceDraftGuard(saveState !== "saved");
  useEffect(() => {
    let active = true;
    alive.current = true;
    const read = async () =>
      (await api<{ board: SavedBoard }>(endpoint, scoped(slug)))
        .board;
    void Promise.all([
      read(),
      api<{ issues: Issue[]; boards: Record<string, BoardSettings> }>(
        "/api/issues",
        scoped(slug),
      ),
    ])
      .then(([saved, data]) => {
        if (!active) return;
        current.current = saved;
        setBoard(saved);
        setIssues(data.issues);
        setProjectBoards(data.boards);
        queue.current = new SavedBoardSaveQueue(
          saved,
          async (config, revision) => {
            const result = await api<{ board: SavedBoard; projectMoves?: BoardProjectMove[] }>(endpoint, {
              ...scoped(slug),
              method: "PATCH",
              // Names belong to metadata management, not layout autosaves.
              body: JSON.stringify({ ...config, name: undefined, revision }),
            });
            // Mirrored lanes also moved entering issues on their project boards, best effort.
            const moves = result.projectMoves ?? [];
            const notice = active ? projectMoveNotice(moves, moveContext.current) : null;
            if (notice) notify(notice.message, notice.variant);
            lastPatchMovedProject.current = moves.some((move) => move.result === "moved");
            return result.board;
          },
          read,
          (state, text = "") => {
            if (active) {
              setSaveState(state);
              setSaveError(text);
            }
          },
          (saved, cardsChanged) => {
            if (!active) return;
            current.current = saved;
            setBoard(saved);
            const knownIds = new Set(moveContext.current.issues.map((issue) => issue.id));
            const hasUnknownCard = saved.cards.some((card) => !knownIds.has(card.issueId));
            const hasTriggers = Object.values(saved.laneTriggers ?? {}).some((actions) => actions.length > 0);
            const movedProject = lastPatchMovedProject.current;
            lastPatchMovedProject.current = false;
            if (hasUnknownCard || hasTriggers || movedProject || (cardsChanged && !!saved.projectSync)) void refreshIssues(false);
          },
        );
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
      alive.current = false;
      queue.current?.dispose();
    };
  }, [slug, endpoint]);
  function update(patch: Partial<PersonalBoardConfig>) {
    if (readOnly || !current.current || saveState === "conflict" || cardLifecycle.running.current) return;
    // A second stale card/config snapshot must not undo server-added related or
    // synchronized cards. Non-placement edits are safely rebased by the queue.
    const placementChange = ["cards", "lanes", "customLanes", "laneLabels", "laneTriggers", "projectSync"].some(key => key in patch);
    if (placementChange && queue.current?.pending) return;
    const next = { ...current.current, ...patch };
    current.current = next;
    setBoard(next);
    queue.current?.update(boardConfig(next));
  }
  async function refreshIssues(refreshBoard = true, refreshDetail = true) {
    if (cardLifecycle.running.current) return;
    const generation = ++issueRefreshGeneration.current;
    setError("");
    try {
      if (refreshBoard) await queue.current?.reload();
      const data = await api<{
        issues: Issue[];
        boards: Record<string, BoardSettings>;
      }>("/api/issues", scoped(slug));
      if (alive.current && generation === issueRefreshGeneration.current) {
        setIssues(data.issues);
        setProjectBoards(data.boards);
        if (refreshDetail) setIssueRefreshRevision(value => value + 1);
      }
    } catch (e) {
      if (alive.current && generation === issueRefreshGeneration.current) setError(`Could not refresh the saved board and issues: ${message(e)}`);
    }
  }
  if (!board || !viewSettings)
    return error ? (
      <div className="personal-boards-page">
        <ErrorNotice error={error} />
        <Button onClick={() => window.location.reload()}>Retry loading</Button>
      </div>
    ) : (
      <Loading />
    );
  const lanes = orderedLanes(board.lanes, board.customLanes, board.laneLabels);
  const definitions = orderedLanes([...LANES, ...board.customLanes].map((lane) => lane.value), board.customLanes, board.laneLabels);
  const sourceLanes = issueBoardLanes(projectBoards);
  // Lanes mapped 1:1 from project boards also move entering issues on those boards.
  const mirrors = mirroredLanes(board.projectSync);
  const mirrorDescription = (lane: string) => [...(mirrors.get(lane) ?? [])].map(([projectId, value]) =>
    `${projects.find((project) => project.id === projectId)?.name ?? "an unavailable project"}: ${projectLaneName(projectBoards, projectId, value)}`).join(", ");
  const fields: FilterFieldDefinition[] = [
    {
      key: "state",
      label: "State",
      options: ["open", "closed", "draft"].map((value) => ({
        value,
        label: value[0].toUpperCase() + value.slice(1),
      })),
    },
    {
      key: "project",
      label: "Project",
      options: [
        { value: "none", label: "No project" },
        ...projects.map((p) => ({ value: p.id, label: p.name })),
      ],
    },
    {
      key: "tagged",
      label: "Tagged users",
      options: [
        { value: "none", label: "No tagged users" },
        ...users.map((u) => ({ value: u.id, label: u.name })),
      ],
    },
    {
      key: "labels",
      label: "Tags",
      options: [
        { value: "none", label: "No tags" },
        ...[...new Set(issues.flatMap((i) => i.labels))]
          .sort()
          .map((label) => ({ value: `label:${label}`, label })),
      ],
    },
    {
      key: "creator",
      label: "Creator",
      options: [
        { value: "unknown", label: "Unknown creator" },
        ...users.map((u) => ({ value: `user:${u.id}`, label: u.name })),
      ],
    },
    {
      key: "lane",
      label: "Project board lane",
      options: [
        { value: "none", label: "No project board lane" },
        ...boardLaneOptions(projectBoards, projects, true),
      ],
    },
    { key: "title", label: "Issue", kind: "text" },
    { key: "number", label: "Number", kind: "number" },
    { key: "created", label: "Created", kind: "date" },
  ];
  // Membership is explicit. Filters and search only narrow already-added cards.
  const memberIds = new Set(board.cards.map((card) => card.issueId));
  const members = issues.filter((issue) => memberIds.has(issue.id));
  const candidates = members.filter((issue) => matchesIssueFilters(issue, board.filters, {
    users,
    lane: sourceLanes.get(issue.id)?.value,
  }));
  const matching = candidates.filter(
    (issue) =>
      `${issue.title} ${issue.number} ${issue.labels.join(" ")} ${users
        .filter((user) => issue.taggedUserIds.includes(user.id))
        .map((user) => user.name)
        .join(" ")}`
        .toLowerCase()
        .includes(
          board.search
            .trim()
            .replace(/^!(?=\d)/, "")
            .toLowerCase(),
        ),
  );
  // Keep the complete saved order, including filtered-out cards. Placement
  // Triggers may additionally mutate issues/project placement on the server.
  const issueActionsLocked = cardLifecycle.busy || saveState !== "saved";
  const configLocked = readOnly || saveState === "conflict" || cardLifecycle.busy;
  const cardPlacementLocked = configLocked || saveState === "error";
  const locked = configLocked || saveState !== "saved";
  // Metadata writes need a settled layout, so a stale autosave cannot follow them.
  const manageLock = saveState === "conflict" ? "Reload the saved version before changing or deleting this view."
    : saveState === "error" ? "Retry saving or reload the saved version before changing or deleting this view."
    : issueActionsLocked || queue.current?.pending ? "Wait until all changes are saved before changing or deleting this view." : undefined;
  function moveCards(ids: string[], lane: string, beforeIssueId: string | null = null) {
    const latest = current.current;
    if (cardPlacementLocked || !latest || !queue.current || !latest.lanes.includes(lane)) return;
    const matchingIds = new Set(matching.map((issue) => issue.id));
    ids = ids.filter((id) => matchingIds.has(id));
    if (!ids.length) return;
    const next = queue.current.enqueueCardOp({ kind: "move", ids, lane, beforeIssueId });
    current.current = next;
    setBoard(next);
    setSelection((selected) => selected.filter((id) => !ids.includes(id)));
  }
  function addCards(ids: string[], lane: string) {
    const latest = current.current;
    if (locked || queue.current?.pending || !latest || !latest.lanes.includes(lane)) throw new Error("Wait for the current save or reload the saved board before adding issues.");
    const placed = new Set(latest.cards.map((card) => card.issueId));
    const readable = new Set(issues.map((issue) => issue.id));
    const additions = [...new Set(ids)].filter((id) => readable.has(id) && !placed.has(id));
    update({ cards: [...personalBoardCards(latest), ...additions.map((issueId) => ({ issueId, lane }))] });
  }
  function removeCards(ids: string[]) {
    const latest = current.current;
    if (cardPlacementLocked || !latest || !queue.current) return;
    const matchingIds = new Set(matching.map((issue) => issue.id));
    const removed = ids.filter((id) => matchingIds.has(id));
    if (!removed.length) return;
    const next = queue.current.enqueueCardOp({ kind: "remove", ids: removed });
    current.current = next;
    setBoard(next);
    setSelection((selected) => selected.filter((id) => !removed.includes(id)));
  }
  // Arranging this board needs no issue rights: every card you can read is
  // sorted, including cards that filters or search hide.
  function sortLane(lane: BoardLane) {
    const latest = current.current;
    if (locked || queue.current?.pending || !latest || !latest.lanes.includes(lane.value)) return;
    const ranks = new Map(issues.map((issue) => [issue.id, issue.rank]));
    const cards = personalBoardCards(latest);
    const sorted = sortLaneByRank(cards, lane.value, (issueId) => ranks.get(issueId));
    if (sorted.every((card, index) => card.issueId === cards[index]!.issueId)) {
      notify(`${lane.label} is already sorted by rank.`);
      return;
    }
    update({ cards: sorted });
    notify(`Sorted ${lane.label} by rank.`);
  }
  function focusLaneAdd(lane: string) {
    const target = collection.current?.querySelector<HTMLButtonElement>(`[data-lane="${CSS.escape(lane)}"] .board-lane-add-trigger`);
    (target || collection.current)?.focus({ preventScroll: true });
  }
  function focusLane(lane?: string) {
    const target = lane ? collection.current?.querySelector<HTMLButtonElement>(`[data-lane="${CSS.escape(lane)}"] .board-lane-menu-trigger`) : null;
    (target || manageLanesTrigger.current)?.focus({ preventScroll: true });
  }
  async function saveLane(lane: string, label?: string) {
    if (locked || queue.current?.pending || !current.current) throw new Error("Wait for the current save or reload the saved board before changing lanes.");
    const latest = current.current;
    if (label === undefined) {
      const template = LANES.find((item) => item.value === lane);
      if (template && definitions.some((item) => item.value !== lane && item.label === template.label)) {
        throw new Error(`Rename the other ${template.label} lane before deleting this default lane.`);
      }
      update(removePersonalLane(latest, lane));
    } else {
      if (!isLaneName(label) || definitions.some((item) => item.value !== lane && item.label === label)) {
        throw new Error("Lane names must be unique lowercase letters and numbers separated by single dashes (up to 60 characters).");
      }
      update({ laneLabels: { ...latest.laneLabels, [lane]: label.trim() } });
    }
  }
  const visibleMatchingIds = matching
    .filter((issue) => {
      const card = viewSettings.cards.find((c) => c.issueId === issue.id);
      return card && !board.hiddenLanes.includes(card.lane) && !board.collapsedLanes.includes(card.lane);
    })
    .map((issue) => issue.id);
  const savedDisplaySummary = `${matching.length}/${members.length} on board · ${lanes.length} lanes${board.hiddenLanes.length > 0 ? ` · ${board.hiddenLanes.length} hidden` : ""}`;
  const savedDisplayOptions = {
    laneCount: lanes.length,
    hiddenLaneCount: board.hiddenLanes.length,
    onManageLanes: () => setSettings(true),
    manageLanesDisabled: locked,
    onRefreshIssues: () => void refreshIssues(),
    refreshDisabled: issueActionsLocked,
    onSelectVisible: () => setSelection(visibleMatchingIds),
    selectVisibleDisabled: cardPlacementLocked || visibleMatchingIds.length === 0,
  };
  return (
    <div className={`project-issues has-integrated-nav-trigger${preview.hasDetails ? " has-detail" : ""}${preview.resizing ? " is-resizing" : ""}`}
      style={{ "--issue-sidebar-width": `${preview.sidebarWidth}px` } as CSSProperties}>
    <div className="project-issues-content personal-boards-page" ref={collection} tabIndex={-1}>
      <div className="collection-chrome">
        <header className="workspace-header-bar">
          <nav className="breadcrumbs" aria-label="Breadcrumb"><Link to={workspacePath(slug, "/views")}>Views</Link></nav>
          <div className="workspace-header-left">
            <MobileNavTrigger />
            <h1 className="collection-title">{board.name}</h1>
            <span className="collection-meta desktop-only-inline"><ViewVisibility view={view} /></span>
            <span className="muted results-count desktop-only-inline" title={`${matching.length} visible issues`}>{matching.length}</span>
            {!readOnly && <span
              role="status"
              className={`personal-save personal-save-${saveState} desktop-only-inline`}
            >
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? "Saved"
                  : "Unsaved"}
            </span>}
          </div>
          <div className="workspace-header-right">
            <div className="search-field desktop-search-field">
              <Search size={14} strokeWidth={1.75} />
              <input
                type="search"
                aria-label="Search board view"
                placeholder="Search issues…"
                value={board.search}
                maxLength={1000}
                disabled={configLocked}
                onChange={(event) => update({ search: event.target.value })}
              />
              {board.search && (
                <button type="button" className="search-clear-btn" aria-label="Clear search" onClick={() => update({ search: "" })}>
                  <X size={12} strokeWidth={2} />
                </button>
              )}
            </div>
            <button
              type="button"
              className={`icon-button mobile-search-toggle${mobileSearchOpen || board.search.trim() ? " is-active" : ""}`}
              aria-label={mobileSearchOpen ? "Hide search" : "Search issues"}
              aria-expanded={mobileSearchOpen}
              onClick={() => setMobileSearchOpen((value) => !value)}
            >
              <Search size={17} strokeWidth={1.85} aria-hidden="true" />
            </button>
            <div className="desktop-only-inline">
              <CollectionDisplayMenu
                mode="board"
                triggerRef={manageLanesTrigger}
                hasIndicator={board.hiddenLanes.length > 0}
                disabled={locked}
                summaryText={savedDisplaySummary}
                board={savedDisplayOptions}
              />
            </div>
            <Button className="workspace-action-btn primary-create-cta" onClick={() => setAdding({})} disabled={locked} aria-label="Add issues">
              <Plus size={14} strokeWidth={2.1} aria-hidden="true" /><span className="cta-label">Add issues</span>
            </Button>
            <ViewActionsMenu view={view} slug={slug} lockReason={manageLock}
              beforeManage={() => { if (!preview.canLeaveDetails()) return false; preview.dismissDetails(); return true; }} onChanged={onViewChanged} />
          </div>
        </header>

        {mobileSearchOpen && (
          <div className="mobile-search-row">
            <div className="search-field mobile-search-input-wrap">
              <Search size={15} strokeWidth={1.8} />
              <input
                ref={mobileSearchInputRef}
                type="search"
                aria-label="Search board view"
                placeholder="Search issues…"
                value={board.search}
                maxLength={1000}
                disabled={configLocked}
                onChange={(event) => update({ search: event.target.value })}
              />
              {board.search && (
                <button type="button" className="search-clear-btn" aria-label="Clear search" onClick={() => update({ search: "" })}>
                  <X size={14} strokeWidth={2} />
                </button>
              )}
            </div>
            <Button type="button" variant="ghost" className="mobile-search-close" onClick={() => setMobileSearchOpen(false)}>Done</Button>
          </div>
        )}

        <div className="mobile-control-strip" role="toolbar" aria-label="Board view controls">
          <div className="mobile-control-strip-left">
            <span className="mobile-strip-count">{matching.length} of {members.length}</span>
          </div>
          <div className="mobile-control-strip-right">
            <button
              type="button"
              className={`mobile-control-pill${board.filters.conditions.length > 0 ? " is-active" : ""}`}
              aria-haspopup="dialog"
              aria-expanded={mobileFiltersOpen}
              onClick={() => setMobileFiltersOpen(true)}
            >
              <ListFilter size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Filters</span>
              {board.filters.conditions.length > 0 && <span className="mobile-pill-count">· {board.filters.conditions.length}</span>}
            </button>
            <button
              type="button"
              className={`mobile-control-pill${board.hiddenLanes.length > 0 ? " has-dot" : ""}`}
              aria-haspopup="dialog"
              aria-expanded={mobileDisplayOpen}
              onClick={() => setMobileDisplayOpen(true)}
            >
              <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>Display</span>
              {board.hiddenLanes.length > 0 && <span className="display-indicator-dot" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
      {(readOnly || !!(error || saveError) || !!dependencyEdges.error || saveState === "error" || saveState === "conflict") && (
        <div className="workspace-notices">
          {readOnly && <p className="view-read-only-note">This view is read-only. Its filters, lanes, automation, and card placement cannot be changed. You can still open and edit issues you have permission to edit.</p>}
          <ErrorNotice error={error || saveError} />
          {dependencyEdges.error && <div className="board-progress-error">
            <ErrorNotice error={`Could not refresh related issue groups: ${dependencyEdges.error}`} />
            <Button variant="secondary" onClick={() => void dependencyEdges.retry()}>Retry related issue groups</Button>
          </div>}
          {(saveState === "error" || saveState === "conflict") && (
            <div className="personal-actions">
              {saveState === "error" && (
                <Button onClick={() => void queue.current?.retry()}>
                  Retry saving
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  if (
                    window.confirm(
                      "Discard unsaved changes and reload the saved board?",
                    )
                  )
                    window.location.reload();
                }}
              >
                Reload saved version
              </Button>
            </div>
          )}
        </div>
      )}
      <BoardView
        settings={viewSettings}
        issues={matching}
        filterBar={<section aria-label="Board view filters">
          <FilterBuilder
            fields={fields}
            value={board.filters}
            disabled={configLocked}
            onChange={(filters) => update({ filters })}
          />
        </section>}
        mobileSelectMode={mobileSelectMode}
        onExitMobileSelectMode={() => setMobileSelectMode(false)}
        dependencyEdges={dependencyEdges.edges}
        tagFilters={tagFilterControls(board.filters, configLocked ? undefined : (filters) => update({ filters }))}
        writableIds={new Set(matching.map((issue) => issue.id))}
        readOnly={readOnly}
        layoutReadOnly={readOnly}
        issueActionsReadOnly={false}
        busy={cardPlacementLocked || !!dependencyDialog}
        actionsBusy={issueActionsLocked || !!dependencyDialog}
        dependencyWritableIds={new Set(matching.filter(issue => issue.access === "full" && !projects.some(project => project.id === issue.projectId && project.archivedAt)).map(issue => issue.id))}
        onDependencies={(ids, mode) => {
          if (issueActionsLocked || !preview.canLeaveDetails()) return;
          preview.dismissDetails();
          setDependencyDialog({ issues: matching.filter(issue => ids.includes(issue.id)), mode });
        }}
        onCreateParent={canCreateParent ? (selected) => {
          if (issueActionsLocked || !selected.length || selected.some(issue => issue.state === "draft") || !preview.canLeaveDetails()) return;
          setCreating({ body: `*Depends on:*\n${selected.map(issue => ` - !${issue.number}`).join("\n")}` });
        } : undefined}
        onCreateIssue={!readOnly && canCreateParent && saveState === "saved" ? (lane) => {
          if (locked || !preview.canLeaveDetails()) return;
          viewingCreatedIssue.current = false;
          setPlacementError("");
          setCreating({ lane });
        } : undefined}
        onAddExistingIssue={!readOnly ? (lane) => setAdding({ lane }) : undefined}
        canManageLanes={!readOnly}
        privateBoard={!shared}
        workspaceBoard={shared}
        hiddenLanes={board.hiddenLanes}
        collapsedLanes={board.collapsedLanes}
        onCollapsedLanesChange={(collapsedLanes) => update({ collapsedLanes })}
        onHideLane={(lane) => {
          update({ hiddenLanes: [...board.hiddenLanes, lane.value] });
          requestAnimationFrame(() => focusLane());
        }}
        onRenameLane={(lane) => setLaneDialog({ lane, kind: "rename" })}
        onRemoveLane={(lane) => setLaneDialog({ lane, kind: "remove" })}
        onReorderLane={(lane, target) => {
          const latest = current.current!;
          update({ lanes: moveLaneTo(latest.lanes, lane, latest.lanes.indexOf(target)) });
        }}
        onReorderCards={moveCards}
        onSortLane={sortLane}
        sortLaneBlocker={() => readOnly ? "This view is read-only." : saveState === "conflict" ? "Reload the saved version before sorting lanes." : undefined}
        onMoveCards={(ids, lane) => moveCards(ids, lane)}
        onRemoveCards={removeCards}
        canChangeIssueState={cardLifecycle.canChange}
        onChangeIssueState={cardLifecycle.change}
        selection={selection}
        onSelectionChange={setSelection}
        selectionKey={JSON.stringify([board.search, board.filters])}
        selectedId={selectedId}
        controls={preview.controls}
        onOpen={preview.openDetails}
        onNavigate={preview.navigateIssue}
        summary={<p className="board-summary muted">{matching.length} of {members.length} added issues · {lanes.length} lanes · {shared ? "placements are shared" : "placements are private"}
          {board.hiddenLanes.length > 0 && ` · ${board.hiddenLanes.length} hidden lanes`}</p>}
        cardContext={renderCardProjectLabel}
        laneBadge={(lane) => mirrors.has(lane.value) ? <Tooltip content={`Mirrors ${mirrorDescription(lane.value)}. Adding or moving a card here also moves its issue there on its project board.`}>
          <span tabIndex={0} aria-label={`${lane.label} mirrors project-board lanes: ${mirrorDescription(lane.value)}`}><Link2 size={13} aria-hidden="true" /></span>
        </Tooltip> : null}
        emptyNotice={!matching.length ? <p className="board-empty-notice">{readOnly ? "No accessible issues match this view’s saved filters and layout."
          : members.length
          ? "No added issues match your filters or search. Adjust them to see more of this board."
          : boardProjectSyncs(board.projectSync).length ? "No readable cards to show yet. Refresh issues to pull the source projects, or add issues manually." : "No issues added yet. Use Add issues to choose cards, or configure one-way project sync in Manage lanes."}</p> : undefined}
      />
    </div>
    <BottomSheet title="Filters" open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
      <div className="mobile-filter-sheet-content">
        <div className="mobile-sheet-section">
          <label className="mobile-sheet-label" htmlFor="mobile-saved-board-search">Search</label>
          <div className="search-field mobile-sheet-search">
            <Search size={15} strokeWidth={1.8} />
            <input
              id="mobile-saved-board-search"
              type="search"
              placeholder="Search issues…"
              value={board.search}
              maxLength={1000}
              disabled={configLocked}
              onChange={(event) => update({ search: event.target.value })}
            />
          </div>
        </div>
        <div className="mobile-sheet-section">
          <span className="mobile-sheet-label">Conditions</span>
          <FilterBuilder
            fields={fields}
            value={board.filters}
            disabled={configLocked}
            onChange={(filters) => update({ filters })}
          />
        </div>
      </div>
    </BottomSheet>
    <BottomSheet title="Display" open={mobileDisplayOpen} onOpenChange={setMobileDisplayOpen}>
      <CollectionDisplayContent
        sheet
        mode="board"
        summaryText={savedDisplaySummary}
        board={savedDisplayOptions}
        mobileSelectMode={mobileSelectMode}
        onToggleMobileSelectMode={() => setMobileSelectMode((value) => !value)}
        onClose={() => setMobileDisplayOpen(false)}
      />
    </BottomSheet>
    {dependencyDialog && <BulkDependencyDialog {...dependencyDialog} onClose={() => setDependencyDialog(null)}
      onSaved={updated => {
        const changes = new Map(updated.map(issue => [issue.id, issue]));
        setIssues(items => items.map(issue => changes.get(issue.id) ?? issue));
        void refreshIssues(false);
      }} />}
    {adding && <AddIssuesToBoardDialog
      settings={viewSettings}
      issues={issues}
      disabled={locked}
      initialLane={adding.lane?.value}
      onClosed={adding.lane ? () => focusLaneAdd(adding.lane!.value) : undefined}
      onAdd={addCards}
      onClose={() => setAdding(null)}
    />}
    {creating && <CreateIssueDialog
      initialBody={creating.body}
      disabled={!!creating.lane && (locked || saveState !== "saved" || !!placementError)}
      placementNotice={creating.lane && <div>
        <p className="muted">{mirrors.has(creating.lane.value)
          ? `New issues are added to ${board.name} → ${creating.lane.label}. This lane mirrors ${mirrorDescription(creating.lane.value)}, so an issue created in one of those projects is also placed in that lane on its project board, whichever project board lane you choose. Board filters may hide new cards.`
          : `New issues are added to ${board.name} → ${creating.lane.label}, independently of the project board lane you choose. Board filters may hide them.`}</p>
        <p role="status">{saveState === "saving" ? "Saving board placement…" : saveState === "saved" ? "All board changes saved" : "Board placement not saved. The issue is already created; do not create it again."}</p>
        <ErrorNotice error={placementError || saveError} />
        {saveState === "error" && <Button type="button" variant="secondary" onClick={() => void queue.current?.retry()}>Retry saving board</Button>}
        {saveState === "conflict" && <p className="muted">Close this dialog and reload the saved board, then add the created issue using Existing issue.</p>}
      </div>}
      onClosed={creating.lane ? () => { if (!viewingCreatedIssue.current) focusLaneAdd(creating.lane!.value); } : undefined}
      onClose={() => setCreating(null)}
      canViewIssue={preview.canLeaveDetails}
      onCreated={(created) => {
        setIssues(items => items.some(issue => issue.id === created.id) ? items : [...items, created]);
        if (creating.lane) {
          const latest = current.current;
          if (locked || !latest || !latest.lanes.includes(creating.lane.value)) {
            setPlacementError(`Issue !${created.number} was created, but its board lane is no longer available. Close this dialog and reload the board, then add the existing issue.`);
          } else {
            // The response issue is not in the fetched issue list yet. Append its
            // placement directly, preserving every existing (including hidden) card.
            update({ cards: [...latest.cards.filter(card => card.issueId !== created.id), { issueId: created.id, lane: creating.lane.value }] });
          }
        }
        void refresh().catch(cause => setError(`Issue !${created.number} was created, but workspace counts could not refresh: ${message(cause)}`));
      }}
      onBoardChanged={(projectId, settings) => setProjectBoards(current => ({ ...current, [projectId]: settings }))}
      onViewIssue={(issue, source) => {
        viewingCreatedIssue.current = true;
        setCreating(null);
        if (preview.desktop) preview.showDetails(issue, source);
        else navigate(issuePath(issue));
      }}
    />}
    {preview.hasDetails && <IssueCollectionDetails preview={preview} inert={cardLifecycle.busy}>
      {(panelActions) => <IssueDetails
        id={selectedId!}
        embedded
        existingTags={issueTags(issues)}
        boards={projectBoards}
        refreshRevision={issueRefreshRevision}
        panelActions={panelActions}
        onPendingChange={preview.onPendingChange}
        onRelationshipsChanged={() => setRelationshipRevision(value => value + 1)}
        onBoardChanged={(projectId, settings) => {
          setProjectBoards((current) => ({ ...current, [projectId]: settings }));
          void refreshIssues(false);
        }}
        onSaved={(updated) => {
          // Refresh inherited deadlines without triggering an editor-refresh loop.
          void refreshIssues(false, false);
          setIssues((items) => items.map((issue) => issue.id === updated.id ? updated : issue));
          setProjectBoards((boards) => Object.fromEntries(Object.entries(boards).map(([projectId, settings]) => [projectId,
            projectId === updated.projectId ? settings : { ...settings, cards: settings.cards.filter((card) => card.issueId !== updated.id) },
          ])));
        }}
        onCreated={(created) => setIssues((items) => items.some((issue) => issue.id === created.id) ? items : [...items, created])}
        onDeleted={(deleted) => {
          preview.dismissDetails();
          setIssues((items) => items.filter((issue) => issue.id !== deleted.id));
          setSelection((selected) => selected.filter((id) => id !== deleted.id));
          setProjectBoards((boards) => Object.fromEntries(Object.entries(boards).map(([projectId, settings]) => [projectId,
            { ...settings, cards: settings.cards.filter((card) => card.issueId !== deleted.id) }])));
          // The server removed its card; reload the board too unless a layout save is still pending.
          void refreshIssues(!queue.current?.pending, false);
          void refresh().catch(cause => setError(`Issue deleted, but workspace counts could not refresh: ${message(cause)}`));
        }}
      />}
    </IssueCollectionDetails>}
      {settings && <BoardLaneSettingsDialog
        settings={viewSettings}
        hiddenLanes={board.hiddenLanes}
        onHiddenLanesChange={(hiddenLanes) => update({ hiddenLanes })}
        readOnly={readOnly}
        disabled={locked}
        privateBoard={!shared}
        workspaceBoard={shared}
        projects={projects}
        projectSync={board.projectSync}
        onSave={async (changes) => {
          if (locked || queue.current?.pending || !current.current || !queue.current) throw new Error("Wait for the current save before saving settings.");
          const next = { ...current.current, ...configurePersonalLanes(current.current, changes) };
          current.current = next;
          setBoard(next);
          await queue.current.save(boardConfig(next));
        }}
        onClose={() => setSettings(false)}
        onClosed={() => focusLane()}
      />}
      {laneDialog && <BoardLaneDialog
        key={`${laneDialog.kind}:${laneDialog.lane.value}`}
        lane={laneDialog.lane}
        kind={laneDialog.kind}
        privateBoard={!shared}
        workspaceBoard={shared}
        disabled={locked}
        onSave={(label) => saveLane(laneDialog.lane.value, label)}
        onClose={() => setLaneDialog(null)}
        onClosed={() => focusLane(laneDialog.lane.value)}
      />}
    </div>
  );
}
