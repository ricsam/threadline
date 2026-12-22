import { useBoardDependencyProgress } from "../lib/use-board-dependency-progress";
import { useBoardDependencyEdges } from "../lib/use-board-dependency-edges";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Columns3,
  List,
  ListFilter,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  LANES,
  type Issue,
  type Project,
  type Lane,
  type BoardSettings,
  type BoardLane,
  type DeletedIssue,
} from "../../shared/types";
import type { ViewSummary } from "../../shared/views";
import { useTableView } from "../lib/table-view";
import { ViewActionsMenu, ViewVisibility } from "../components/view-actions";
import { moveLaneTo, orderedLanes } from "../../shared/board";
import { canCreateIssues } from "../../shared/access";
import { matchesIssueSearch } from "../../shared/issue-filters";
import { api, message } from "../lib/api";
import { useWorkspace, useWorkspaceDraftGuard, issuePath, projectPath, workspacePath, canCreateInWorkspace } from "../lib/workspace";
import { ProjectBoardQueue, projectBoardOpMayModifyIssues, type ProjectBoardCardOp } from "../lib/project-board-queue";
import { Button, ErrorNotice, Loading, Modal } from "../components/ui/primitives";
import { Snackbar, useNotification } from "../components/ui/snackbar";
import { ActionMenu, type ActionMenuItem } from "../components/ui/action-menu";
import { CreateIssueDialog } from "../components/create-issue-dialog";
import { ProjectAccessSummary } from "../components/project-access";
import { ProjectOwnership, RequestEditAccess } from "../components/project-roles";
import { IssueTable, issueTableFilterFields } from "../components/issue-table";
import { initialIssueTableState, issueTableRows, type IssueTableState } from "../lib/issue-table";
import { useIssueTablePreferences } from "../lib/issue-table-preferences";
import { useIssueTableDisplay } from "../lib/use-issue-table-display";
import { CollectionDisplayContent, CollectionDisplayMenu } from "../components/collection-display-menu";
import { BottomSheet } from "../components/ui/bottom-sheet";
import { FilterBuilder } from "../components/filter-builder";
import { MobileNavTrigger } from "../lib/navigation";
import { loadProjectView, saveProjectView, type ProjectView } from "../lib/project-view-preferences";
import { BoardSettingsDialog } from "../components/board-settings";
import { BoardAddIssuesDialog } from "../components/board-add-issues";
import { BoardView } from "../components/board-view";
import { BoardLaneDialog } from "../components/board-lane-menu";
import { BulkDependencyDialog, type DependencyAction } from "../components/bulk-dependency-dialog";
import { BulkTagDialog } from "../components/bulk-tag-dialog";
import { BulkLabelDialog } from "../components/bulk-label-dialog";
import { DeleteIssuesDialog } from "../components/delete-issues-dialog";
import { issueDeletionBlocker } from "../lib/issue-deletion";
import { IssueDetails } from "./detail";
import { IssueCollectionDetails } from "../components/issue-collection-details";
import {
  ArchiveProjectDialog,
  ArchivedProjectNotice,
} from "../components/lifecycle";
import { useIssuePreview } from "../lib/use-issue-preview";
import { useIssueRankUpdates, withIssueRank } from "../lib/issue-votes";
import { useBoardIssueState } from "../lib/use-board-issue-state";
import { NEW_ISSUE_KEYS, newIssueTooltip } from "../lib/issue-shortcuts";
import { useGloballyCreatedIssues, useGloballyCreatedBoards, useIssueCreationHandler } from "../lib/issue-creation";
import { issueTags } from "../lib/issue-tags";
import { boardLaneOptions, issueBoardLanes } from "../lib/issue-board-lanes";
import { BoardFilters, matchesBoardFilters } from "../components/board-filters";
import { tagFilterControls } from "../lib/tag-filters";
import { useBoardPreferences } from "../components/board-preferences";
import "./board-order.css";
import "./board-preferences.css";

export function IssuesPage({ view, savedView, onViewChanged }: { view?: ProjectView; savedView?: ViewSummary; onViewChanged?: (view: ViewSummary) => void }) {
  const { slug } = useParams();
  const location = useLocation();
  const { user, projects } = useWorkspace();
  const pathname = location.pathname.replace(/\/+$/, "");
  const board = !savedView && view === "board";
  const project = slug ? projects.find((item) => item.slug === slug) : undefined;
  // Neutral project links restore the preference before mounting a collection.
  // Explicit view URLs (including List) keep refresh and browser history stable.
  if (project && !view) {
    const state = new URLSearchParams(location.search).get("state");
    const preferredView = state === "open" || state === "closed" || state === "draft" ? "list" : loadProjectView(user.id, project);
    return <Navigate to={{ pathname: `${projectPath(project)}/${preferredView}`, search: location.search, hash: location.hash }} replace state={location.state} />;
  }
  return <ProjectIssues key={`${user.id}:${pathname}`} slug={savedView ? "" : slug || ""} board={board} savedView={savedView} onViewChanged={onViewChanged} />;
}

function ProjectIssues({ slug, board, savedView, onViewChanged }: { slug: string; board: boolean; savedView?: ViewSummary; onViewChanged?: (view: ViewSummary) => void }) {
  const { refresh, user, users, projects, workspace } = useWorkspace();
  const tableView = useTableView(savedView, workspace?.slug);
  const all = !slug;
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [issues, setIssues] = useState<Issue[]>([]);
  // Votes anywhere on the page (rows, cards, the detail panel) update its ranks.
  useIssueRankUpdates((issueId, rank) => setIssues((current) => withIssueRank(current, issueId, rank)));
  const bulkChangingState = useRef(false);
  const preview = useIssuePreview({ issues, blocked: () => bulkChangingState.current || cardLifecycle.running.current });
  const { selectedId, desktop, collection, sidebarWidth, resizing, canLeaveDetails,
    openDetails, navigateIssue, onPendingChange, dismissDetails } = preview;
  const [project, setProject] = useState<Project | null>(null);
  // Sidebar menus rename or archive projects through the shared workspace copy. Apply only
  // later changes to that copy: when this page loads, its own project response is fresher.
  const sharedProject = project ? projects.find((item) => item.id === project.id) : undefined;
  const previousSharedProject = useRef<Project | undefined>(undefined);
  useEffect(() => {
    const previous = previousSharedProject.current;
    previousSharedProject.current = sharedProject;
    if (!sharedProject || previous?.id !== sharedProject.id) return;
    const changes: Partial<Project> = {};
    if (previous.name !== sharedProject.name) changes.name = sharedProject.name;
    if (previous.description !== sharedProject.description) changes.description = sharedProject.description;
    if (previous.archivedAt !== sharedProject.archivedAt) Object.assign(changes, { archivedAt: sharedProject.archivedAt, archivedById: sharedProject.archivedById });
    if (previous.access !== sharedProject.access) changes.access = sharedProject.access;
    if (previous.canManageLanes !== sharedProject.canManageLanes) changes.canManageLanes = sharedProject.canManageLanes;
    // Roles change through settings, the inbox or someone else's decision.
    for (const key of ["ownerId", "owner", "editors", "projectRole", "canManageEditors", "canRequestEdit", "editRequest", "pendingEditRequests"] as const)
      if (JSON.stringify(previous[key]) !== JSON.stringify(sharedProject[key])) Object.assign(changes, { [key]: sharedProject[key] });
    const keys = Object.keys(changes) as (keyof Project)[];
    if (keys.length) setProject((current) => current?.id === sharedProject.id && keys.some((key) => JSON.stringify(current[key]) !== JSON.stringify(changes[key])) ? { ...current, ...changes } : current);
  }, [sharedProject]);
  const movedOutIds = useRef(new Set<string>());
  const globallyCreated = useGloballyCreatedIssues();
  const processedCreatedIssues = useRef(globallyCreated);
  const globallyCreatedBoards = useGloballyCreatedBoards();
  // Only creations observed during this mount may supersede the fetched board.
  // Provider snapshots from earlier visits can predate later moves/reorders.
  const processedCreatedBoards = useRef(globallyCreatedBoards);
  const [boardSettings, setBoardSettings] = useState<BoardSettings>({
    lanes: LANES.map((lane) => lane.value),
    cards: [],
    customLanes: [],
  });
  const [pendingCardMoves, setPendingCardMoves] = useState(false);
  useWorkspaceDraftGuard(pendingCardMoves);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const drainNeedsIssues = useRef(false);
  const drainNeedsCounts = useRef(false);
  const drainTouchedDetail = useRef(false);
  const drainHandler = useRef<() => void>(() => {});
  const boardQueue = useRef<ProjectBoardQueue | null>(null);
  const getBoardQueue = () => {
    if (!boardQueue.current) {
      boardQueue.current = new ProjectBoardQueue(
        boardSettings,
        (projected, pending) => {
          setBoardSettings(projected);
          setPendingCardMoves(pending);
        },
        () => drainHandler.current(),
      );
    }
    return boardQueue.current;
  };
  useEffect(() => {
    const queue = getBoardQueue();
    return () => {
      queue.dispose();
      if (boardQueue.current === queue) boardQueue.current = null;
    };
  }, [slug]);
  const adoptBoardSettings = useCallback((next: BoardSettings | ((current: BoardSettings) => BoardSettings)) => {
    getBoardQueue().adopt(next);
  }, []);
  const [workspaceBoards, setWorkspaceBoards] = useState<Record<string, BoardSettings>>({});
  const listBoards = all ? workspaceBoards : project ? { [project.id]: boardSettings } : {};
  const listBoardLanes = issueBoardLanes(listBoards);
  const laneOptions = boardLaneOptions(listBoards, projects, all);
  function listBoardChanged(projectId: string, settings: BoardSettings) {
    if (all) setWorkspaceBoards((current) => ({ ...current, [projectId]: settings }));
    else if (projectId === project?.id) adoptBoardSettings(settings);
    void refreshBoardIssues().catch(cause => setError(`Board saved, but issues could not refresh: ${message(cause)}`));
  }
  const [configureBoard, setConfigureBoard] = useState(false);
  const manageLanesTrigger = useRef<HTMLButtonElement>(null);
  const [laneDialog, setLaneDialog] = useState<{ lane: BoardLane; kind: "rename" | "remove" } | null>(null);
  const [addToBoard, setAddToBoard] = useState<{ lane?: BoardLane } | null>(null);
  const [unassignedTableState, setUnassignedTableState] = useState<IssueTableState | null>(null);
  const unassignedTrigger = useRef<HTMLButtonElement>(null);
  const openingUnassignedIssue = useRef(false);
  function openUnassignedIssue(issue: Issue, opener: HTMLAnchorElement) {
    if (!navigateIssue(issue, opener)) return false;
    openingUnassignedIssue.current = true;
    setUnassignedTableState(null);
    return true;
  }
  const [laneDragging, setLaneDragging] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    // Only remember a view the user actually reached, never a failed load.
    if (project && !loading && !loadFailed) saveProjectView(user.id, project, board ? "board" : "list");
  }, [user.id, project, board, loading, loadFailed]);
  const [progressRevision, setProgressRevision] = useState(0);
  const [issueRefreshRevision, setIssueRefreshRevision] = useState(0);
  const boardIssueRequest = useRef(0);
  useEffect(() => () => { ++boardIssueRequest.current; }, [slug]);
  async function refreshBoardIssues(refreshDetail = true) {
    const request = ++boardIssueRequest.current;
    const data = await api<{ issues: Issue[]; boards?: Record<string, BoardSettings> }>(all ? "/api/issues" : `/api/projects/${encodeURIComponent(slug)}/issues`);
    if (request !== boardIssueRequest.current) return;
    setIssues(data.issues);
    if (all && data.boards) setWorkspaceBoards(data.boards);
    setProgressRevision(value => value + 1);
    if (refreshDetail) setIssueRefreshRevision(value => value + 1);
  }
  const refreshProgress = useCallback(() => setProgressRevision((value) => value + 1), []);
  drainHandler.current = () => {
    const needIssues = drainNeedsIssues.current;
    const needCounts = drainNeedsCounts.current;
    const needDetail = drainTouchedDetail.current;
    drainNeedsIssues.current = false;
    drainNeedsCounts.current = false;
    drainTouchedDetail.current = false;
    if (needIssues) {
      void Promise.all([refresh(), refreshBoardIssues()]).catch((cause) =>
        setError(`Board updated, but issues or workspace counts could not refresh: ${message(cause)}`),
      );
    } else {
      if (needDetail) setIssueRefreshRevision((value) => value + 1);
      if (needCounts) {
        void refresh().catch((cause) =>
          setError(`Board updated, but workspace counts could not refresh: ${message(cause)}`),
        );
      }
    }
  };
  const cardMembershipKey = useMemo(
    () => JSON.stringify(boardSettings.cards.map((card) => card.issueId).sort()),
    [boardSettings.cards],
  );
  const dependencyProgress = useBoardDependencyProgress(slug, board && !loading && !loadFailed && !!project,
    cardMembershipKey, progressRevision);
  const dependencyEdges = useBoardDependencyEdges(workspace?.slug, board && !loading && !loadFailed && !!project,
    cardMembershipKey, progressRevision, issues);
  const [error, setError] = useState("");
  const [listQuery, setListQuery] = useState("");
  const [boardPreferences, updateBoardPreferences, boardFilterOverrides] = useBoardPreferences(user.id, project?.id, boardSettings.defaultFilters);
  const { filters: boardFilters, collapsedLanes, hiddenLanes } = boardPreferences;
  // Project List and Board have always shared their search when switching views.
  const query = savedView ? tableView.draft?.search ?? "" : all ? listQuery : boardPreferences.search;
  const setQuery = (search: string) => savedView ? tableView.update({ search }) : all ? setListQuery(search) : updateBoardPreferences({ search });
  const setBoardFilters = (filters: typeof boardFilters) => updateBoardPreferences({ filters });
  const issueById = useMemo(() => new Map(issues.map((issue) => [issue.id, issue])), [issues]);
  const visibleBoardCardIds = useMemo(() => {
    const laneSet = new Set(boardSettings.lanes);
    const collapsedSet = new Set(collapsedLanes);
    const hiddenSet = new Set(hiddenLanes);
    const ids = new Set<string>();
    for (const card of boardSettings.cards) {
      if (!laneSet.has(card.lane) || collapsedSet.has(card.lane) || hiddenSet.has(card.lane)) continue;
      const issue = issueById.get(card.issueId);
      if (issue && matchesBoardFilters(issue, card.lane, boardFilters, users) && matchesIssueSearch(issue, query, users)) {
        ids.add(card.issueId);
      }
    }
    return ids;
  }, [boardSettings.cards, boardSettings.lanes, collapsedLanes, hiddenLanes, issueById, boardFilters, users, query]);
  const preferenceScope = savedView ? `workspace:${workspace!.id}:view:${savedView.id}` : all ? `workspace:${workspace!.id}` : project ? `project:${project.id}` : null;
  const tableDisplay = useIssueTableDisplay({
    userId: user.id,
    preferenceScope: preferenceScope ?? "workspace:pending",
    includeProject: all,
    columnPreferenceScope: savedView && preferenceScope ? preferenceScope : undefined,
  });
  const tableSelectPageRef = useRef<(() => void) | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileDisplayOpen, setMobileDisplayOpen] = useState(false);
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mobileSearchOpen) mobileSearchInputRef.current?.focus();
  }, [mobileSearchOpen]);
  const [personalTableState, setPersonalTableState] = useIssueTablePreferences(user.id, preferenceScope);
  // Saved filters come exclusively from this view, never from All issues/browser
  // preferences. Sort remains personal; no filter draft is persisted locally.
  const tableState = savedView ? { ...personalTableState, filters: tableView.draft?.filters ?? initialIssueTableState.filters } : personalTableState;
  function setTableState(next: IssueTableState) {
    if (!savedView) { setPersonalTableState(next); return; }
    if (next.sort !== personalTableState.sort || next.direction !== personalTableState.direction) {
      setPersonalTableState({ ...personalTableState, sort: next.sort, direction: next.direction });
    }
    if (next.filters !== tableState.filters) tableView.update({ filters: next.filters });
  }
  // Older links to the closed list now initialize the visible State chip.
  useEffect(() => {
    const state = searchParams.get("state");
    if (savedView || board || (!all && !project) || (state !== "open" && state !== "closed" && state !== "draft")) return;
    setTableState({ ...tableState, filters: { ...tableState.filters, conditions: [
      { id: "linked-state", field: "state", operator: "is", value: state },
      ...tableState.filters.conditions.filter((filter) => filter.field !== "state" && filter.id !== "linked-state"),
    ] } });
    const next = new URLSearchParams(searchParams);
    next.delete("state");
    navigate({ search: next.toString(), hash: location.hash }, { replace: true, state: location.state });
  }, [savedView, board, all, project, searchParams]);
  const [open, setOpen] = useState(false);
  const [initialBody, setInitialBody] = useState<string | undefined>();
  const [creationLane, setCreationLane] = useState<BoardLane | null>(null);
  const viewingCreatedIssue = useRef(false);
  function openCreation(lane: BoardLane | null = null) {
    setCreationLane(lane);
    viewingCreatedIssue.current = false;
    setInitialBody(undefined);
    setOpen(true);
  }
  function focusLaneAdd(lane: string) {
    const target = collection.current?.querySelector<HTMLButtonElement>(`[data-lane="${CSS.escape(lane)}"] .board-lane-add-trigger`);
    (target || collection.current)?.focus({ preventScroll: true });
  }
  const canCreateParent = canCreateInWorkspace(workspace) || projects.some(p => canCreateIssues(p.access) && !p.archivedAt);
  function createParent(selected: Issue[]) {
    if (!canCreateParent || bulkChangingState.current || boardBusy.current || !selected.length || selected.some(issue => issue.state === "draft") || !canLeaveDetails()) return;
    setCreationLane(null);
    setInitialBody(`**Depends on:** ${selected.map(issue => `!${issue.number}`).join(", ")}`);
    setOpen(true);
  }
  const [archivingProject, setArchivingProject] = useState(false);
  const [projectInfo, setProjectInfo] = useState(false);
  const pageMenuTrigger = useRef<HTMLButtonElement>(null);
  const restorePageMenuFocus = (event: Event) => { event.preventDefault(); pageMenuTrigger.current?.focus({ preventScroll: true }); };
  useIssueCreationHandler(() => { if (!bulkChangingState.current && !boardBusy.current) openCreation(); }, !loading && !loadFailed && (all || !!project));
  useEffect(() => {
    if (loading) return;
    const previousIds = new Set(processedCreatedIssues.current.map((issue) => issue.id));
    const newlyCreated = globallyCreated.filter((issue) => !previousIds.has(issue.id));
    setIssues((current) => {
      const additions = newlyCreated.filter((issue) => !movedOutIds.current.has(issue.id) && (all || issue.projectId === project?.id) && !current.some((item) => item.id === issue.id));
      return additions.length ? [...current, ...additions] : current;
    });
    processedCreatedIssues.current = globallyCreated;
  }, [globallyCreated, loading, all, project?.id]);
  useEffect(() => {
    if (loading) return;
    const changed = Object.fromEntries(Object.entries(globallyCreatedBoards).filter(
      ([id, settings]) => processedCreatedBoards.current[id] !== settings,
    ));
    if (all && Object.keys(changed).length) setWorkspaceBoards((current) => ({ ...current, ...changed }));
    else if (project && changed[project.id]) adoptBoardSettings(changed[project.id]);
    processedCreatedBoards.current = globallyCreatedBoards;
  }, [globallyCreatedBoards, loading, all, project?.id]);
  const existingTags = useMemo(() => issueTags(issues), [issues]);
  const [boardSaving, setSaving] = useState<string | null>(null);
  const boardBusy = useRef(false);
  const [boardSelection, setBoardSelection] = useState<string[]>([]);
  const [boardOutcome, setBoardOutcome] = useState("");
  const dismissBoardOutcome = useCallback(() => setBoardOutcome(""), []);
  useEffect(() => { setBoardOutcome(""); setBoardSelection([]); }, [board]);
  const [dependencyDialog, setDependencyDialog] = useState<{ issues: Issue[]; mode: DependencyAction } | null>(null);
  function editDependencies(ids: string[], mode: DependencyAction) {
    if (bulkChangingState.current || boardBusy.current || cardLifecycle.running.current) return;
    const targets = issues.filter(issue => ids.includes(issue.id));
    if (!targets.length || targets.some(issue => issue.state === "draft") || mode === "dependencies" && targets.some(issue => !writableIds.has(issue.id))) return;
    // The chosen parent may be the open preview, even when it is not selected.
    if (selectedId) {
      if (!canLeaveDetails()) return;
      dismissDetails();
    }
    setDependencyDialog({ issues: targets, mode });
  }
  const [tagging, setTagging] = useState<{ ids: string[]; kind: "mentions" | "labels" } | null>(null);
  function tagIssues(ids: string[], kind: "mentions" | "labels" = "mentions") {
    if (project?.archivedAt || bulkChangingState.current || boardBusy.current || !ids.length) return;
    ids = ids.filter(id => issues.some(issue => issue.id === id && issue.access === "full"));
    if (!ids.length) return;
    if (selectedId && ids.includes(selectedId)) {
      if (!canLeaveDetails()) return;
      dismissDetails();
    }
    setTagging({ ids: [...ids], kind });
  }
  function tagsSaved(updated: Issue[]) {
    const changes = new Map(updated.map((issue) => [issue.id, issue]));
    setIssues((current) => current.map((issue) => changes.get(issue.id) ?? issue));
  }
  const notify = useNotification();
  const [deleting, setDeleting] = useState<Issue[] | null>(null);
  const deletedSelection = useRef(false);
  /** Remove permanently deleted issues from everything this page shows. */
  function issuesDeleted(deleted: DeletedIssue[]) {
    const ids = new Set(deleted.map((issue) => issue.id));
    if (selectedId && ids.has(selectedId)) dismissDetails();
    const withoutDeleted = (settings: BoardSettings) => ({ ...settings, cards: settings.cards.filter((card) => !ids.has(card.issueId)) });
    setIssues((current) => current.filter((issue) => !ids.has(issue.id)));
    adoptBoardSettings(withoutDeleted);
    setWorkspaceBoards((current) => Object.fromEntries(Object.entries(current).map(([projectId, settings]) => [projectId, withoutDeleted(settings)])));
    setBoardSelection((current) => current.filter((id) => !ids.has(id)));
    // Remaining issues can lose prerequisites or inherited deadlines.
    void Promise.all([refresh(), refreshBoardIssues(false)])
      .catch((cause) => setError(`Issues deleted, but the list could not refresh: ${message(cause)}`));
  }
  function deleteIssues(ids: string[]) {
    if (bulkChangingState.current || boardBusy.current || cardLifecycle.running.current) return;
    const targets = issues.filter((issue) => ids.includes(issue.id));
    if (!targets.length || targets.some((issue) => issueDeletionBlocker(issue, user, workspace, projects))) return;
    // Never discard a preview's draft silently.
    if (selectedId && targets.some((issue) => issue.id === selectedId)) {
      if (!canLeaveDetails()) return;
      dismissDetails();
    }
    setDeleting(targets);
  }
  const [retry, setRetry] = useState(0);
  const [changingIssueState, setChangingIssueState] = useState<"open" | "closed" | null>(null);
  const cardLifecycle = useBoardIssueState({
    blocked: () => bulkChangingState.current || boardBusy.current,
    beforeChange: (issue) => {
      if (selectedId === issue.id) {
        if (!canLeaveDetails()) return false;
        dismissDetails();
      }
      return true;
    },
    onChanged: (updated) => {
      setIssues(current => current.map(issue => issue.id === updated.id ? updated : issue));
      refreshProgress();
    },
    onError: setError,
  });
  const saving = changingIssueState || cardLifecycle.busy ? "changing-state" : boardSaving;
  async function changeIssueState(ids: string[], state: "open" | "closed"): Promise<{ updatedIds: string[]; error?: string }> {
    if (bulkChangingState.current || boardBusy.current || cardLifecycle.running.current || readOnly) return { updatedIds: [] };
    const previousState = state === "closed" ? "open" : "closed";
    const action = state === "closed" ? "close" : "reopen";
    const outcome = state === "closed" ? "closed" : "reopened";
    const targets = issues.filter((issue) => ids.includes(issue.id) && writableIds.has(issue.id) && issue.state === previousState);
    if (!targets.length) return { updatedIds: [] };
    // Do not silently discard an editor draft when its issue is part of the batch.
    if (selectedId && targets.some((issue) => issue.id === selectedId)) {
      if (!canLeaveDetails()) return { updatedIds: [] };
      dismissDetails();
    }
    bulkChangingState.current = true;
    setChangingIssueState(state);
    const updatedIds: string[] = [];
    const failures: string[] = [];
    try {
      // Bound concurrency; each result is committed independently so failed
      // items can be retried without submitting successful state changes again.
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, targets.length) }, async () => {
        while (next < targets.length) {
          const issue = targets[next++]!;
          try {
            const { issue: updated } = await api<{ issue: Issue }>(`/api/issues/${issue.id}`, {
              method: "PATCH",
              body: JSON.stringify({ state }),
            });
            updatedIds.push(updated.id);
            setIssues((current) => current.map((item) => item.id === updated.id ? updated : item));
          } catch (cause) {
            failures.push(`!${issue.number}: ${message(cause)}`);
          }
        }
      }));
      if (updatedIds.length) {
        refreshProgress();
        void refresh().catch((cause) => setError(`Issues ${outcome}, but workspace counts could not refresh: ${message(cause)}`));
      }
      return {
        updatedIds,
        error: failures.length ? `Could not ${action} ${failures.length} issue${failures.length === 1 ? "" : "s"}. ${failures.join("; ")}` : undefined,
      };
    } finally {
      bulkChangingState.current = false;
      setChangingIssueState(null);
    }
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setError("");
    Promise.all([
      all ? Promise.resolve({ project: null }) : api<{ project: Project }>(
        `/api/projects/${encodeURIComponent(slug)}`,
      ),
      api<{ issues: Issue[]; boards?: Record<string, BoardSettings> }>(all ? "/api/issues" :
        `/api/projects/${encodeURIComponent(slug)}/issues`,
      ),
      all ? Promise.resolve({ board: { lanes: [], cards: [], customLanes: [] } }) : api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(slug)}/board`,
      ),
    ])
      .then(([p, i, b]) => {
        if (active) {
          setProject(p.project);
          setIssues(i.issues);
          adoptBoardSettings(b.board);
          setWorkspaceBoards(i.boards ?? {});
        }
      })
      .catch((e) => { if (active) { setLoadFailed(true); setError(message(e)); } })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [slug, retry]);
  async function closeBoardIssues(ids: string[]) {
    if (boardBusy.current || bulkChangingState.current) return;
    setError("");
    setBoardOutcome("");
    const result = await changeIssueState(ids, "closed");
    setBoardSelection((current) => current.filter((id) => !result.updatedIds.includes(id)));
    if (result.updatedIds.length) setBoardOutcome(`${result.updatedIds.length} issue${result.updatedIds.length === 1 ? "" : "s"} closed.`);
    if (result.error) setError(result.error);
  }
  function changeBoard(ids: string[], next?: Lane) {
    if (saving || bulkChangingState.current || boardBusy.current || project?.archivedAt || (next && !boardSettings.lanes.includes(next))) return;
    const placed = new Map(boardSettings.cards.map((card) => [card.issueId, card.lane]));
    const targets = ids.flatMap((id) => visibleBoardCardIds.has(id) && placed.has(id) && issueById.get(id)?.access === "full" ? [issueById.get(id)!] : []);
    if (!targets.length) return;
    const queue = getBoardQueue();
    setError("");
    const targetIds = targets.map((issue) => issue.id);
    if (next) {
      const moving = targets.filter((issue) => placed.get(issue.id) !== next);
      if (!moving.length) {
        setBoardSelection((current) => current.filter((id) => !targetIds.includes(id)));
        setBoardOutcome(`${targets.length} of ${targets.length} issues moved.`);
        return;
      }
      const movingIds = moving.map((issue) => issue.id);
      const op: ProjectBoardCardOp = { kind: "move", ids: movingIds, lane: next };
      setBoardSelection((current) => current.filter((id) => !targetIds.includes(id)));
      queue.enqueue(
        op,
        async (confirmed) => {
          const confirmedLane = new Map(confirmed.cards.map((card) => [card.issueId, card.lane]));
          const pending = moving.filter((issue) => confirmedLane.has(issue.id) && confirmedLane.get(issue.id) !== next);
          if (!pending.length) return confirmed;
          if (pending.length === 1) {
            const result = await api<{ board: BoardSettings }>(
              `/api/projects/${encodeURIComponent(slug)}/board/issues/${pending[0]!.id}`,
              { method: "PATCH", body: JSON.stringify({ lane: next }) },
            );
            return result.board;
          }
          try {
            const result = await api<{ board: BoardSettings }>(
              `/api/projects/${encodeURIComponent(slug)}/board/issues/reorder`,
              { method: "POST", body: JSON.stringify({ issueIds: pending.map((issue) => issue.id), lane: next, beforeIssueId: null }) },
            );
            return result.board;
          } catch {
            // Fall back to serial per-issue moves so a single failed card leaves
            // successful moves committed and reports exact per-issue failures.
            let latest = confirmed;
            const failures: string[] = [];
            const succeeded: string[] = [];
            for (const issue of pending) {
              try {
                const result = await api<{ board: BoardSettings }>(
                  `/api/projects/${encodeURIComponent(slug)}/board/issues/${issue.id}`,
                  { method: "PATCH", body: JSON.stringify({ lane: next }) },
                );
                latest = result.board;
                succeeded.push(issue.id);
              } catch (cause) {
                failures.push(`!${issue.number}: ${message(cause)}`);
              }
            }
            if (failures.length) {
              setError(`Could not move ${failures.length} issue${failures.length === 1 ? "" : "s"}. ${failures.join("; ")}`);
              if (!succeeded.length) throw new Error(failures.join("; "));
            }
            return latest;
          }
        },
        {
          onSuccess: ({ previous, next: updated }) => {
            drainNeedsCounts.current = true;
            if (projectBoardOpMayModifyIssues(previous, updated, op)) drainNeedsIssues.current = true;
            if (selectedIdRef.current && movingIds.includes(selectedIdRef.current)) drainTouchedDetail.current = true;
            setBoardOutcome(`${targets.length} of ${targets.length} issues moved.`);
          },
          onError: (cause) => {
            setError(`Could not move ${moving.length} issue${moving.length === 1 ? "" : "s"}. ${message(cause)}`);
          },
        },
      );
      return;
    }
    const op: ProjectBoardCardOp = { kind: "remove", ids: targetIds };
    setBoardSelection((current) => current.filter((id) => !targetIds.includes(id)));
    queue.enqueue(
      op,
      async (confirmed) => {
        let latest = confirmed;
        const succeeded: string[] = [];
        const failures: string[] = [];
        for (const issue of targets) {
          try {
            const result = await api<{ board: BoardSettings }>(
              `/api/projects/${encodeURIComponent(slug)}/board/issues/${issue.id}`,
              { method: "DELETE" },
            );
            latest = result.board;
            succeeded.push(issue.id);
          } catch (cause) {
            failures.push(`!${issue.number}: ${message(cause)}`);
          }
        }
        setBoardOutcome(`${succeeded.length} of ${targets.length} issues removed from board.`);
        if (failures.length) {
          setError(`Could not remove ${failures.length} issue${failures.length === 1 ? "" : "s"}. ${failures.join("; ")}`);
          if (!succeeded.length) throw new Error(failures.join("; "));
        }
        return latest;
      },
      {
        onSuccess: () => {
          drainNeedsCounts.current = true;
          if (selectedIdRef.current && targetIds.includes(selectedIdRef.current)) drainTouchedDetail.current = true;
        },
      },
    );
  }
  function reorderCards(ids: string[], lane: Lane, beforeIssueId: string | null) {
    ids = ids.filter((id) => visibleBoardCardIds.has(id) && issueById.get(id)?.access === "full");
    if (saving || bulkChangingState.current || boardBusy.current || project?.archivedAt || !ids.length || !boardSettings.lanes.includes(lane)) return;
    setError("");
    const op: ProjectBoardCardOp = { kind: "reorder", ids, lane, beforeIssueId };
    setBoardSelection((current) => current.filter((id) => !ids.includes(id)));
    getBoardQueue().enqueue(
      op,
      async () => {
        const result = await api<{ board: BoardSettings }>(`/api/projects/${encodeURIComponent(slug)}/board/issues/reorder`, {
          method: "POST", body: JSON.stringify({ issueIds: ids, lane, beforeIssueId }),
        });
        return result.board;
      },
      {
        onSuccess: ({ previous, next }) => {
          drainNeedsCounts.current = true;
          if (projectBoardOpMayModifyIssues(previous, next, op)) drainNeedsIssues.current = true;
          if (selectedIdRef.current && ids.includes(selectedIdRef.current)) drainTouchedDetail.current = true;
          setBoardOutcome(`${ids.length} issue${ids.length === 1 ? "" : "s"} reordered.`);
        },
        onError: (cause) => {
          // Keep the saved order on failure; never manufacture a successful drop.
          setError(`Could not reorder issues: ${message(cause)}`);
        },
      },
    );
  }
  // The server sorts the whole lane by current ranks, including cards that
  // filters or search hide here; cards hidden from you keep their places.
  async function sortLane(lane: BoardLane) {
    if (saving || bulkChangingState.current || boardBusy.current || project?.archivedAt || !boardSettings.lanes.includes(lane.value)) return;
    boardBusy.current = true;
    setSaving(`lane:${lane.value}`);
    setError("");
    setBoardOutcome("");
    const order = (settings: BoardSettings) => JSON.stringify(settings.cards.filter((card) => card.lane === lane.value).map((card) => card.issueId));
    try {
      await boardQueue.current?.whenIdle();
      const before = boardQueue.current?.confirmedBoard ?? boardSettings;
      const result = await api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(slug)}/board/lanes/${encodeURIComponent(lane.value)}/sort`,
        { method: "POST", body: JSON.stringify({ by: "rank" }) },
      );
      const changed = order(result.board) !== order(before);
      adoptBoardSettings(result.board);
      setBoardOutcome(changed ? `Sorted ${lane.label} by rank.` : `${lane.label} is already sorted by rank.`);
      // Ranks may have changed since this page loaded: refresh in the background without freezing the board.
      void Promise.all([refresh(), refreshBoardIssues()]).catch((cause) =>
        setError(`Lane sorted, but issues or workspace counts could not refresh: ${message(cause)}`),
      );
    } catch (cause) {
      setError(`Could not sort ${lane.label} by rank: ${message(cause)}`);
    } finally {
      boardBusy.current = false;
      setSaving(null);
    }
  }
  function boardSaved(settings: BoardSettings) {
    const previousLanes = new Map(boardSettings.cards.map((card) => [card.issueId, card.lane]));
    const destinations = new Set(settings.cards.filter((card) => previousLanes.has(card.issueId) && previousLanes.get(card.issueId) !== card.lane).map((card) => card.lane));
    updateBoardPreferences({
      hiddenLanes: hiddenLanes.filter((lane) => settings.lanes.includes(lane) && !destinations.has(lane)),
      collapsedLanes: collapsedLanes.filter((lane) => settings.lanes.includes(lane) && !destinations.has(lane)),
    });
    adoptBoardSettings(settings);
    void Promise.all([refresh(), refreshBoardIssues()]).catch((e) => setError(`Board saved, but issues could not refresh: ${message(e)}`));
  }
  function focusLane(lane?: Lane) {
    const target = lane ? collection.current?.querySelector<HTMLButtonElement>(`[data-lane="${CSS.escape(lane)}"] .board-lane-menu-trigger`) : null;
    (target || manageLanesTrigger.current || collection.current)?.focus({ preventScroll: true });
  }
  function hideLane(lane: BoardLane) {
    updateBoardPreferences({ hiddenLanes: [...hiddenLanes, lane.value] });
    setBoardOutcome(`${lane.label} hidden from your view. Restore it from Manage lanes.`);
    requestAnimationFrame(() => focusLane());
  }
  async function saveLane(lane: Lane, label?: string) {
    if (saving || bulkChangingState.current || boardBusy.current || !project?.canManageLanes || project.archivedAt) throw new Error("Only the project's owner and editors can manage lanes on an active board.");
    boardBusy.current = true;
    setSaving(`lane:${lane}`);
    try {
      await boardQueue.current?.whenIdle();
      const result = await api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(slug)}/board/lanes/${encodeURIComponent(lane)}`,
        label === undefined ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ label }) },
      );
      boardSaved(result.board);
      setBoardOutcome(label === undefined ? "Lane deleted. Its issues moved to the first remaining lane." : `Lane renamed to ${label}.`);
    } finally {
      boardBusy.current = false;
      setSaving(null);
    }
  }
  // Dropping a lane on another lane puts it in that lane's position.
  async function reorderLane(lane: Lane, target: Lane) {
    const previous = boardSettings;
    const index = previous.lanes.indexOf(target);
    if (saving || bulkChangingState.current || boardBusy.current || !project?.canManageLanes || project.archivedAt || lane === target || index < 0 || !previous.lanes.includes(lane))
      return;
    boardBusy.current = true;
    setSaving(`lane:${lane}`);
    setError("");
    adoptBoardSettings((current) => ({ ...current, lanes: moveLaneTo(current.lanes, lane, index) }));
    try {
      await boardQueue.current?.whenIdle();
      const result = await api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(slug)}/board/lanes/${encodeURIComponent(lane)}`,
        { method: "PATCH", body: JSON.stringify({ index }) },
      );
      adoptBoardSettings(result.board);
    } catch (e) {
      adoptBoardSettings(previous);
      setError(message(e));
    } finally {
      boardBusy.current = false;
      setSaving(null);
    }
  }
  function issueCreated(issue: Issue) {
    // Creation is already committed. A workspace refresh failure must not invite
    // a duplicate submission or prevent the next draft from being started.
    if (all || issue.projectId === project?.id) setIssues((current) => [...current, issue]);
    void refresh().catch((e) =>
      setError(
        `Issue !${issue.number} was created, but workspace counts could not refresh: ${message(e)}`,
      ),
    );
  }
  // Archived projects are read-only until restored.
  const writableIds = useMemo(() => {
    const archivedIds = new Set(projects.filter((item) => item.archivedAt).map((item) => item.id));
    return new Set(issues.filter((issue) => issue.access === "full" && !(issue.projectId && archivedIds.has(issue.projectId))).map((issue) => issue.id));
  }, [issues, projects]);
  const lanes = useMemo(
    () => orderedLanes(boardSettings.lanes, boardSettings.customLanes, boardSettings.laneLabels),
    [boardSettings.lanes, boardSettings.customLanes, boardSettings.laneLabels],
  );
  const placements = useMemo(
    () => new Map(boardSettings.cards.map((card) => [card.issueId, card.lane])),
    [boardSettings.cards],
  );
  const boardIssues = useMemo(
    () => boardSettings.cards.flatMap((card) => issueById.get(card.issueId) ?? []),
    [boardSettings.cards, issueById],
  );
  const searched = useMemo(
    () => (board ? boardIssues : issues).filter((i) => matchesIssueSearch(i, query, users)),
    [board, boardIssues, issues, query, users],
  );
  const boardCandidates = useMemo(
    () => searched.filter((issue) => matchesBoardFilters(issue, placements.get(issue.id), boardFilters, users)),
    [searched, placements, boardFilters, users],
  );
  if (loading || (savedView && !tableView.loaded && !tableView.error)) return <Loading />;
  if (savedView && !tableView.loaded) return <section><h1>{savedView.name}</h1><ErrorNotice error={tableView.error} />
    <Button disabled={tableView.busy} onClick={() => void tableView.reload()}>Retry loading table view</Button>{" "}<Link to={workspacePath(workspace!.slug, "/views")}>Back to views</Link></section>;
  if (loadFailed || (!all && !project))
    return (
      <>
        <ErrorNotice error={error} />
        <Button onClick={() => setRetry((v) => v + 1)}>Retry</Button>
      </>
    );
  const canCreate = all ? canCreateInWorkspace(workspace) || projects.some(p => canCreateIssues(p.access) && !p.archivedAt) : !project?.archivedAt && canCreateIssues(project?.access);
  const readOnly = !!project?.archivedAt || (project?.access !== "full" && !writableIds.size);
  const canManageLanes = !!project?.canManageLanes && !project.archivedAt;
  const hiddenCount = boardIssues.filter(
    (issue) => !boardSettings.lanes.includes(placements.get(issue.id)!) || hiddenLanes.includes(placements.get(issue.id)!),
  ).length;
  const unassignedCount = Math.max(0, issues.length - boardIssues.length);
  const filtered = board ? boardCandidates.filter((issue) => boardSettings.lanes.includes(placements.get(issue.id)!) && !hiddenLanes.includes(placements.get(issue.id)!)) : issueTableRows(searched, users, tableState, projects, listBoardLanes);
  const openUnassignedModal = () => setUnassignedTableState({
    ...initialIssueTableState,
    // Match the summary, including closed issues, regardless of saved list/board filters.
    filters: { conjunction: "and", conditions: [{ id: "unassigned-lane", field: "lane", operator: "is", value: "none" }] },
  });
  const activeFilterCount = board ? boardFilters.conditions.length : tableState.filters.conditions.length;
  const displayHasIndicator = board
    ? boardFilterOverrides.filtersOverridden || hiddenLanes.length > 0
    : tableDisplay.hasCustomColumns;
  const displaySummaryText = board
    ? `${boardIssues.length}/${issues.length} on board · ${lanes.length} lanes${hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ""}`
    : `${filtered.length} of ${issues.length} issues`;
  const boardDisplayOptions = board ? {
    laneCount: lanes.length,
    hiddenLaneCount: hiddenLanes.length,
    unassignedCount,
    onManageLanes: () => void getBoardQueue().whenIdle().then(() => setConfigureBoard(true)),
    manageLanesDisabled: !!saving || laneDragging,
    onAddExisting: () => void getBoardQueue().whenIdle().then(() => setAddToBoard({})),
    addExistingDisabled: !!saving || readOnly,
    onViewUnassigned: openUnassignedModal,
    viewUnassignedDisabled: !!saving,
    filterDefaults: project ? {
      slug,
      defaults: boardSettings.defaultFilters,
      filters: boardFilters,
      overridden: boardFilterOverrides.filtersOverridden,
      canManage: !!project.canManageLanes,
      disabled: !!saving,
      onReset: boardFilterOverrides.resetFilters,
      onSaved: (defaultFilters: typeof boardSettings.defaultFilters) => adoptBoardSettings((current) => ({ ...current, defaultFilters })),
    } : undefined,
    onSelectVisible: () => setBoardSelection([...visibleBoardCardIds]),
    selectVisibleDisabled: !!saving || visibleBoardCardIds.size === 0,
  } : undefined;
  const tableDisplayOptions = !board ? {
    visibleColumnCount: tableDisplay.visibleColumnCount,
    totalColumnCount: tableDisplay.totalColumnCount,
    onConfigureColumns: () => tableDisplay.setConfiguringColumns(true),
    pageSize: tableDisplay.pageSize,
    onPageSizeChange: tableDisplay.setPageSize,
    onSelectAllPage: () => tableSelectPageRef.current?.(),
    selectAllPageDisabled: filtered.length === 0,
  } : undefined;
  const tableFilterFields = !board
    ? issueTableFilterFields({ allIssues: issues, users, projects: all ? projects : undefined, laneOptions })
    : [];
  const boardResetDefaultLink = boardFilterOverrides.filtersOverridden ? (
    <Button
      type="button"
      variant="ghost"
      className="filter-reset-default"
      disabled={!!saving}
      onClick={() => {
        boardFilterOverrides.resetFilters();
        notify("Default filters restored for this browser.");
      }}
    >
      <RotateCcw size={11} strokeWidth={2} aria-hidden="true" />
      Reset to default
    </Button>
  ) : undefined;
  const pageTitle = savedView ? savedView.name : all ? "All issues" : project!.name;
  const pageMenu: ActionMenuItem[] = all ? [
    { id: "save-view", label: savedView ? "Save as new view" : "Save as view", onSelect: () => {
      if (canLeaveDetails()) navigate(workspacePath(workspace!.slug, "/views"), { state: { create: true, kind: "table", filters: tableState.filters, search: query } });
    } },
  ] : [
    { id: "about", label: "About this project", onSelect: () => setProjectInfo(true) },
    ...(workspace?.canManage ? [
      { id: "access", label: "Manage workspace access", onSelect: () => { if (canLeaveDetails()) navigate(workspacePath(workspace!.slug, "/settings")); } },
    ] : []),
    ...(project!.access === "full" ? [
      { id: "settings", label: "Project settings", onSelect: () => { if (canLeaveDetails()) navigate(`${projectPath(project!)}/settings`); } },
      ...(!project!.archivedAt ? [{ id: "archive", label: "Archive project", onSelect: () => setArchivingProject(true) }] : []),
    ] : []),
  ];
  return (
    <div
      className={`project-issues has-integrated-nav-trigger${preview.hasDetails ? " has-detail" : ""}${resizing ? " is-resizing" : ""}`}
      style={{ "--issue-sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <div className="project-issues-content" ref={collection} tabIndex={-1}>
        <div className="collection-chrome">
          <header className="workspace-header-bar">
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              {savedView ? <Link to={workspacePath(workspace!.slug, "/views")}>Views</Link>
                : all ? <Link to={workspacePath(workspace!.slug)}>{workspace!.name}</Link>
                : <Link to={workspacePath(workspace!.slug, "/projects")}>Projects</Link>}
            </nav>
            <div className="workspace-header-left">
              <MobileNavTrigger />
              {savedView && <Link className="personal-back-link" to={workspacePath(workspace!.slug, "/views")}>← Views</Link>}
              <h1 className="collection-title">{pageTitle}</h1>
              {savedView && <span className="collection-meta desktop-only-inline"><ViewVisibility view={savedView} /></span>}
              {!all && <div className="view-toggle desktop-only-inline" role="group" aria-label="View mode">
                <Link className={!board ? "active" : ""} aria-current={!board ? "page" : undefined} to={`${projectPath(project!)}/list`}>
                  <List size={14} strokeWidth={1.75} aria-hidden="true" />
                  List
                </Link>
                <Link className={board ? "active" : ""} aria-current={board ? "page" : undefined} to={`${projectPath(project!)}/board`}>
                  <Columns3 size={14} strokeWidth={1.75} aria-hidden="true" />
                  Board
                </Link>
              </div>}
              <span className="count results-count desktop-only-inline" title={`${filtered.length} visible issues`}>{filtered.length}</span>
              {!savedView && !all && project && <div className="collection-meta desktop-only-inline"><ProjectOwnership project={project} compact /></div>}
            </div>
            <div className="workspace-header-right">
              <div className="search-field desktop-search-field">
                <Search size={14} strokeWidth={1.75} />
                <input
                  aria-label="Search issues"
                  placeholder="Search issues…"
                  value={query}
                  disabled={savedView ? tableView.controlsDisabled : board && !!saving}
                  maxLength={savedView ? 1000 : undefined}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button type="button" className="search-clear-btn" aria-label="Clear search" onClick={() => setQuery("")}>
                    <X size={12} strokeWidth={2} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className={`icon-button mobile-search-toggle${mobileSearchOpen || query.trim() ? " is-active" : ""}`}
                aria-label={mobileSearchOpen ? "Hide search" : "Search issues"}
                aria-expanded={mobileSearchOpen}
                onClick={() => setMobileSearchOpen((value) => !value)}
              >
                <Search size={17} strokeWidth={1.85} aria-hidden="true" />
              </button>
              <div className="desktop-only-inline">
                <CollectionDisplayMenu
                  mode={board ? "board" : "table"}
                  triggerRef={manageLanesTrigger}
                  hasIndicator={displayHasIndicator}
                  disabled={board && !!saving}
                  summaryText={displaySummaryText}
                  board={boardDisplayOptions}
                  table={tableDisplayOptions}
                />
              </div>
              {!savedView && !all && project && <div className="desktop-only-inline"><RequestEditAccess project={project} onChange={setProject} /></div>}
              {canCreate && <Button className="workspace-action-btn primary-create-cta" disabled={!!saving} onClick={() => openCreation()} title={newIssueTooltip()} aria-label="New issue" aria-keyshortcuts={NEW_ISSUE_KEYS}>
                <Plus size={14} strokeWidth={2.1} aria-hidden="true" /><span className="cta-label">New issue</span>
              </Button>}
              {savedView && onViewChanged ? <ViewActionsMenu view={savedView} slug={workspace!.slug} items={pageMenu}
                lockReason={tableView.dirty ? "Save or discard filter changes before changing or deleting this view."
                  : tableView.busy || saving ? "Wait for the current save to finish before changing or deleting this view." : undefined}
                beforeManage={() => { if (!canLeaveDetails()) return false; dismissDetails(); return true; }} onChanged={onViewChanged} />
                : <ActionMenu triggerRef={pageMenuTrigger} label={all ? "Issue list actions" : "Project actions"} items={pageMenu} />}
            </div>
          </header>

          {mobileSearchOpen && (
            <div className="mobile-search-row">
              <div className="search-field mobile-search-input-wrap">
                <Search size={15} strokeWidth={1.8} />
                <input
                  ref={mobileSearchInputRef}
                  type="search"
                  aria-label="Search issues"
                  placeholder="Search issues…"
                  value={query}
                  disabled={savedView ? tableView.controlsDisabled : board && !!saving}
                  maxLength={savedView ? 1000 : undefined}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button type="button" className="search-clear-btn" aria-label="Clear search" onClick={() => setQuery("")}>
                    <X size={14} strokeWidth={2} />
                  </button>
                )}
              </div>
              <Button type="button" variant="ghost" className="mobile-search-close" onClick={() => setMobileSearchOpen(false)}>Done</Button>
            </div>
          )}

          <div className="mobile-control-strip" role="toolbar" aria-label="View controls">
            <div className="mobile-control-strip-left">
              {!all ? (
                <div className="view-toggle" role="group" aria-label="View mode">
                  <Link className={!board ? "active" : ""} to={`${projectPath(project!)}/list`}>
                    <List size={13} strokeWidth={1.8} />
                    List
                  </Link>
                  <Link className={board ? "active" : ""} to={`${projectPath(project!)}/board`}>
                    <Columns3 size={13} strokeWidth={1.8} />
                    Board
                  </Link>
                </div>
              ) : (
                <span className="mobile-strip-count">{filtered.length} {filtered.length === 1 ? "issue" : "issues"}</span>
              )}
            </div>
            <div className="mobile-control-strip-right">
              <button
                type="button"
                className={`mobile-control-pill${activeFilterCount > 0 ? " is-active" : ""}`}
                aria-haspopup="dialog"
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen(true)}
              >
                <ListFilter size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Filters</span>
                {activeFilterCount > 0 && <span className="mobile-pill-count">· {activeFilterCount}</span>}
              </button>
              <button
                type="button"
                className={`mobile-control-pill${displayHasIndicator ? " has-dot" : ""}`}
                aria-haspopup="dialog"
                aria-expanded={mobileDisplayOpen}
                onClick={() => setMobileDisplayOpen(true)}
              >
                <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Display</span>
                {displayHasIndicator && <span className="display-indicator-dot" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
        {savedView && <div className="workspace-notices">
          <p className="view-read-only-note">This table dynamically shows matching issues you can access across the workspace. Filters and search belong to this view. Sorting, columns, and rows per page are personal preferences for this view only.</p>
          {savedView.access === "write" && <p className="view-read-only-note">Use Save filters to keep search and filter changes. Issue actions save separately; discarding filter changes does not undo issue edits.</p>}
          {savedView.access === "read" && <p className="view-read-only-note">This view is read-only: saved filters and search cannot be changed. Issue actions still follow your issue permissions.</p>}
          <div className="views-toolbar" aria-label="Saved table filters">
            {savedView.access === "write" && <>
              <Button disabled={!tableView.dirty || tableView.controlsDisabled} onClick={() => void tableView.save()}>Save filters</Button>
              <Button variant="secondary" disabled={!tableView.dirty || tableView.busy || !!tableView.recovery} onClick={tableView.discard}>Discard filter changes</Button>
            </>}
            <Button variant="secondary" disabled={tableView.busy} onClick={() => void tableView.reload()}>Reload saved filters</Button>
            <Button variant="secondary" disabled={!!saving} onClick={() => void refreshBoardIssues().catch(cause => setError(`Could not refresh issues: ${message(cause)}`))}>Refresh issues</Button>
            <span role="status" className="muted">{tableView.busy ? "Loading or saving filters…" : tableView.recovery ? "Filter save needs attention" : tableView.dirty ? "Unsaved filter changes" : "Filters saved"}</span>
          </div>
          <ErrorNotice error={tableView.error} />
          {tableView.recovery === "check" && <Button variant="secondary" disabled={tableView.busy} onClick={() => void tableView.checkSaved()}>Check saved version</Button>}
        </div>}
        {(project?.access === "create-issue" || project?.access === "read+create-issue" || (project?.archivedAt && project.access === "full") || !!error || (board && (!!dependencyProgress.error || !!dependencyEdges.error))) && <div className="workspace-notices">
          {project?.access === "create-issue" && <p className="read-only-note">You can create issues and view, edit, and comment on your own issues only.</p>}
          {project?.access === "read+create-issue" && <p className="read-only-note">You can view all published issues, create issues, and edit and comment on your own issues.</p>}
          {project?.archivedAt && project.access === "full" && (
            <ArchivedProjectNotice project={project} onChange={setProject} />
          )}
          <ErrorNotice error={error} />
          {board && dependencyProgress.error && <div className="board-progress-error">
            <ErrorNotice error={`Could not refresh dependency progress: ${dependencyProgress.error}`} />
            <Button variant="secondary" onClick={() => void dependencyProgress.retry()}>Retry dependency progress</Button>
          </div>}
          {board && dependencyEdges.error && <div className="board-progress-error">
            <ErrorNotice error={`Could not refresh related issue groups: ${dependencyEdges.error}`} />
            <Button variant="secondary" onClick={() => void dependencyEdges.retry()}>Retry related issue groups</Button>
          </div>}
        </div>}
        {board ? (
          <>
            <Snackbar message={boardOutcome} onDismiss={dismissBoardOutcome} />
            <BoardView settings={boardSettings} issues={boardCandidates} writableIds={writableIds}
              filterBar={<BoardFilters value={boardFilters} onChange={setBoardFilters}
                lanes={lanes} tags={existingTags} users={users} disabled={!!saving}
                inlineActions={boardResetDefaultLink} />}
              mobileSelectMode={mobileSelectMode}
              onExitMobileSelectMode={() => setMobileSelectMode(false)}
              readOnly={readOnly} busy={!!saving} canManageLanes={canManageLanes}
              onCreateParent={canCreateParent ? createParent : undefined}
              onDependencies={editDependencies}
              tagFilters={tagFilterControls(boardFilters, saving ? undefined : setBoardFilters)}
              onCreateIssue={canCreate ? (lane) => {
                if (!boardBusy.current && !bulkChangingState.current && canLeaveDetails()) openCreation(lane);
              } : undefined}
              onAddExistingIssue={!readOnly ? (lane) => void getBoardQueue().whenIdle().then(() => setAddToBoard({ lane })) : undefined}
              hiddenLanes={hiddenLanes} collapsedLanes={collapsedLanes}
              onCollapsedLanesChange={(lanes) => updateBoardPreferences({ collapsedLanes: lanes })}
              onHideLane={hideLane} onRenameLane={(lane) => setLaneDialog({ lane, kind: "rename" })}
              onRemoveLane={(lane) => setLaneDialog({ lane, kind: "remove" })}
              onReorderLane={reorderLane} onReorderCards={reorderCards}
              onSortLane={sortLane}
              sortLaneBlocker={(lane) => project?.archivedAt ? "Restore the project to sort its lanes."
                : readOnly ? "You need edit access to sort lanes."
                : boardSettings.cards.some((card) => card.lane === lane.value && issueById.has(card.issueId) && !writableIds.has(card.issueId))
                  ? "Sorting moves every card in the lane, and you cannot edit some of its issues." : undefined}
              onMoveCards={changeBoard} onRemoveCards={(ids) => changeBoard(ids)}
              canChangeIssueState={cardLifecycle.canChange} onChangeIssueState={cardLifecycle.change}
              selection={boardSelection} onSelectionChange={setBoardSelection}
              selectionKey={JSON.stringify([query, boardFilters, project?.archivedAt])}
              selectedId={selectedId} controls={desktop && selectedId ? "issue-detail-sidebar" : undefined}
              onOpen={openDetails} onNavigate={navigateIssue} progress={dependencyProgress.progress}
              dependencyEdges={dependencyEdges.edges}
              onLaneDragChange={setLaneDragging}
              summary={<p className="board-summary muted">
                {`${boardIssues.length}/${issues.length}`}
                {unassignedCount > 0 ? <>
                  {" · "}<button type="button" className="board-summary-link" ref={unassignedTrigger}
                    aria-haspopup="dialog" disabled={!!saving}
                    onClick={openUnassignedModal}>{unassignedCount} unassigned</button>
                </> : ` · ${lanes.length} lanes`}
                {hiddenCount > 0 && ` · ${hiddenCount} hidden`}
              </p>}
              onCloseIssues={(ids) => void closeBoardIssues(ids)} closingIssues={changingIssueState === "closed"}
              onTagIssues={(ids) => tagIssues(ids)} onLabelIssues={(ids) => tagIssues(ids, "labels")}
              emptyNotice={boardIssues.length === 0 ? <p className="board-empty-notice">
                No work on the board yet. Use Add issues to place work in a lane. The list keeps all your issues.
              </p> : filtered.length === 0 ? <p className="board-empty-notice">
                No visible issues. Clear filters, check your search, or restore a lane using Manage lanes.
              </p> : undefined}
            />
          </>
        ) : (
          <IssueTable
            preferenceScope={preferenceScope!}
            columnPreferenceScope={savedView ? preferenceScope! : undefined}
            filtersReadOnly={!!savedView && tableView.controlsDisabled}
            issues={filtered}
            allIssues={issues}
            users={users}
            projects={all ? projects : undefined}
            boardLanes={listBoardLanes}
            laneOptions={laneOptions}
            state={tableState}
            onChange={setTableState}
            paginationKey={query}
            readOnly={readOnly}
            onChangeIssueState={changeIssueState}
            onDeleteIssues={deleteIssues}
            onCreateParent={canCreateParent ? createParent : undefined}
            onDependencies={editDependencies}
            selectedId={selectedId}
            controls={desktop && selectedId ? "issue-detail-sidebar" : undefined}
            onOpen={openDetails}
            onNavigate={navigateIssue}
            onTagIssues={tagIssues}
            onLabelIssues={(ids) => tagIssues(ids, "labels")}
            onBoardChanged={listBoardChanged}
            display={tableDisplay}
            displayTriggerRef={manageLanesTrigger}
            selectPageRef={tableSelectPageRef}
            mobileSelectMode={mobileSelectMode}
            onExitMobileSelectMode={() => setMobileSelectMode(false)}
          />
        )}
      </div>
      <BottomSheet
        title="Filters"
        open={mobileFiltersOpen}
        onOpenChange={setMobileFiltersOpen}
      >
        <div className="mobile-filter-sheet-content">
          <div className="mobile-sheet-section">
            <label className="mobile-sheet-label" htmlFor="mobile-filter-search">Search</label>
            <div className="search-field mobile-sheet-search">
              <Search size={15} strokeWidth={1.8} />
              <input
                id="mobile-filter-search"
                type="search"
                placeholder="Search issues…"
                value={query}
                disabled={savedView ? tableView.controlsDisabled : board && !!saving}
                maxLength={savedView ? 1000 : undefined}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button type="button" className="search-clear-btn" aria-label="Clear search" onClick={() => setQuery("")}>
                  <X size={14} strokeWidth={2} />
                </button>
              )}
            </div>
          </div>
          <div className="mobile-sheet-section">
            <span className="mobile-sheet-label">Conditions</span>
            {board ? (
              <BoardFilters
                value={boardFilters}
                onChange={setBoardFilters}
                lanes={lanes}
                tags={existingTags}
                users={users}
                disabled={!!saving}
                inlineActions={boardResetDefaultLink}
              />
            ) : (
              <FilterBuilder
                fields={tableFilterFields}
                value={tableState.filters}
                disabled={!!savedView && tableView.controlsDisabled}
                onChange={(filters) => { if (!(savedView && tableView.controlsDisabled)) setTableState({ ...tableState, filters }); }}
              />
            )}
          </div>
          {board && project && (
            <div className="mobile-sheet-section mobile-sheet-defaults">
              <span className="mobile-sheet-label">Filter defaults</span>
              <div className="display-defaults-status">
                <span className={`display-defaults-dot${boardFilterOverrides.filtersOverridden ? " is-overridden" : ""}`} aria-hidden="true" />
                <span>
                  {boardFilterOverrides.filtersOverridden
                    ? "Custom browser overrides"
                    : boardSettings.defaultFilters
                      ? "Using project defaults"
                      : "Using default open filter"}
                </span>
              </div>
              <p className="display-defaults-note">
                Filter changes stay in this browser. Manage shared defaults under Display.
              </p>
            </div>
          )}
        </div>
      </BottomSheet>
      <BottomSheet
        title="Display"
        open={mobileDisplayOpen}
        onOpenChange={setMobileDisplayOpen}
      >
        <CollectionDisplayContent
          sheet
          mode={board ? "board" : "table"}
          summaryText={displaySummaryText}
          board={boardDisplayOptions}
          table={tableDisplayOptions}
          mobileSelectMode={mobileSelectMode}
          onToggleMobileSelectMode={() => setMobileSelectMode((value) => !value)}
          onClose={() => setMobileDisplayOpen(false)}
        />
      </BottomSheet>
      {preview.hasDetails && <IssueCollectionDetails preview={preview} inert={changingIssueState !== null || cardLifecycle.busy}>
        {(panelActions) => (
            <IssueDetails
              id={selectedId!}
              existingTags={existingTags}
              embedded
              boards={listBoards}
              refreshRevision={issueRefreshRevision}
              panelActions={panelActions}
              onBoardChanged={listBoardChanged}
              onCreated={issueCreated}
              onRelationshipsChanged={refreshProgress}
              onPendingChange={onPendingChange}
              onDeleted={(deleted) => issuesDeleted([deleted])}
              onSaved={(updated) => {
                refreshProgress();
                // A deadline or directive edit can affect every descendant, not just this row.
                void refreshBoardIssues(false).catch(cause => setError(`Saved, but related deadlines could not refresh: ${message(cause)}`));
                if (all) {
                  setWorkspaceBoards((current) => Object.fromEntries(Object.entries(current).map(([projectId, settings]) => [
                    projectId, projectId === updated.projectId ? settings : {
                      ...settings, cards: settings.cards.filter((card) => card.issueId !== updated.id),
                    },
                  ])));
                }
                const belongsHere = all || updated.projectId === project?.id;
                if (belongsHere) movedOutIds.current.delete(updated.id);
                setIssues((current) => {
                  if (!belongsHere) return current.filter((issue) => issue.id !== updated.id);
                  return current.some((issue) => issue.id === updated.id)
                    ? current.map((issue) => issue.id === updated.id ? updated : issue)
                    : [...current, updated];
                });
                if (!all && updated.projectId !== project?.id) {
                  movedOutIds.current.add(updated.id);
                  adoptBoardSettings((current) => ({ ...current, cards: current.cards.filter((card) => card.issueId !== updated.id) }));
                }
                // Keep the detail mounted: moving a project must not discard its draft.
              }}
            />
        )}
      </IssueCollectionDetails>}
      {board && project && unassignedTableState && <Modal title="Unassigned issues"
        description="Project issues not assigned to a board lane, including closed issues. Adjust the table filters to explore."
        open onOpenChange={(open) => { if (!open && !changingIssueState) setUnassignedTableState(null); }}
        className="board-unassigned-dialog"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (openingUnassignedIssue.current) {
            openingUnassignedIssue.current = false;
            preview.detailSidebar.current?.focus({ preventScroll: true });
          } else unassignedTrigger.current?.focus({ preventScroll: true });
        }}>
        <IssueTable
          preferenceScope={`project:${project.id}:unassigned`}
          issues={issueTableRows(issues, users, unassignedTableState, projects, listBoardLanes)}
          allIssues={issues}
          users={users}
          boardLanes={listBoardLanes}
          laneOptions={laneOptions}
          state={unassignedTableState}
          onChange={setUnassignedTableState}
          paginationKey="unassigned"
          readOnly={readOnly}
          onChangeIssueState={changeIssueState}
          onCreateParent={canCreateParent ? createParent : undefined}
          onDependencies={editDependencies}
          selectedId={selectedId}
          onOpen={(event, issue) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openUnassignedIssue(issue, event.currentTarget);
          }}
          onNavigate={openUnassignedIssue}
          onTagIssues={tagIssues}
          onLabelIssues={(ids) => tagIssues(ids, "labels")}
          onBoardChanged={listBoardChanged}
          inDialog
        />
      </Modal>}
      {project && <Modal title="About this project" open={projectInfo} onOpenChange={setProjectInfo} onCloseAutoFocus={restorePageMenuFocus}>
        <div className="form-stack"><h2>{project.name}</h2>
          {project.description && <p className="project-description">{project.description}</p>}
          <ProjectAccessSummary project={project} />
          <div className="form-actions"><Button onClick={() => setProjectInfo(false)}>Done</Button></div>
        </div>
      </Modal>}
      {project && <ArchiveProjectDialog project={project} open={archivingProject} onOpenChange={setArchivingProject} onChange={setProject} onCloseAutoFocus={restorePageMenuFocus} />}
      {dependencyDialog && <BulkDependencyDialog {...dependencyDialog}
        onSaved={updated => {
          tagsSaved(updated); refreshProgress();
          void refreshBoardIssues().catch(cause => setError(`Dependencies saved, but related issues could not refresh: ${message(cause)}`));
        }}
        onClose={() => setDependencyDialog(null)} />}
      {tagging?.kind === "mentions" && <BulkTagDialog slug={slug || undefined} issueIds={tagging.ids} users={users}
        onSaved={tagsSaved} onClose={() => setTagging(null)} />}
      {tagging?.kind === "labels" && <BulkLabelDialog slug={slug || undefined} issueIds={tagging.ids}
        existingLabels={existingTags}
        onSaved={tagsSaved} onClose={() => setTagging(null)} />}
      {deleting && <DeleteIssuesDialog issues={deleting} onClose={() => setDeleting(null)}
        onCloseAutoFocus={(event) => {
          // The selection actions disappear with the deleted issues; keep focus in the list.
          if (!deletedSelection.current) return;
          deletedSelection.current = false;
          event.preventDefault();
          collection.current?.focus({ preventScroll: true });
        }}
        onDeleted={(deleted) => {
          deletedSelection.current = true;
          setDeleting(null);
          issuesDeleted(deleted);
          notify(deleted.length === 1 ? `Deleted issue !${deleted[0]!.number}.` : `Deleted ${deleted.length} issues.`);
        }} />}
      {laneDialog && <BoardLaneDialog key={`${laneDialog.kind}:${laneDialog.lane.value}`} lane={laneDialog.lane} kind={laneDialog.kind}
        onSave={(label) => saveLane(laneDialog.lane.value, label)} onClose={() => setLaneDialog(null)}
        onClosed={() => focusLane(laneDialog.lane.value)} />}
      {configureBoard && (
        <BoardSettingsDialog
          slug={slug}
          settings={boardSettings}
          hiddenLanes={hiddenLanes}
          onHiddenLanesChange={(lanes) => updateBoardPreferences({ hiddenLanes: lanes })}
          readOnly={!canManageLanes}
          onSaved={boardSaved}
          onClose={() => setConfigureBoard(false)}
          onClosed={() => focusLane()}
        />
      )}
      {addToBoard && (
        <BoardAddIssuesDialog
          slug={slug}
          settings={boardSettings}
          issues={issues}
          onSaved={boardSaved}
          initialLane={addToBoard.lane?.value}
          onClosed={addToBoard.lane ? () => focusLaneAdd(addToBoard.lane!.value) : undefined}
          onClose={() => setAddToBoard(null)}
        />
      )}
      {open && (
        <CreateIssueDialog
          initialBody={initialBody}
          initialLane={creationLane?.value}
          onClosed={creationLane ? () => { if (!viewingCreatedIssue.current) focusLaneAdd(creationLane.value); } : undefined}
          project={canCreate ? project : null}
          existingTags={canCreate ? existingTags : undefined}
          onCreated={issueCreated}
          onBoardChanged={listBoardChanged}
          onClose={() => { setOpen(false); setInitialBody(undefined); }}
          canViewIssue={canLeaveDetails}
          onViewIssue={(issue, source) => {
            viewingCreatedIssue.current = true;
            if (!preview.desktop || !all && issue.projectId !== project?.id) {
              setOpen(false);
              navigate(issuePath(issue));
              return;
            }
            setOpen(false);
            preview.showDetails(issue, source);
          }}
        />
      )}
    </div>
  );
}
