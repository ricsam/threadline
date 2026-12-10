import { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown, Columns3, FolderKanban } from "lucide-react";
import { orderedLanes } from "../../shared/board";
import { canCreateIssues } from "../../shared/access";
import { LANES, type BoardSettings, type Issue } from "../../shared/types";
import { api, message } from "../lib/api";
import { useWorkspace, canCreateInWorkspace, canCreateProjectsInWorkspace } from "../lib/workspace";
import { Button, ErrorNotice } from "./ui/primitives";
import { SearchableSelect } from "./ui/searchable-select";
import "./issue-placement-controls.css";

type Props = {
  issue: Issue;
  /** The current project's fresh board, when the parent already has it. */
  board?: BoardSettings;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onMoved: (issue: Issue) => void;
  onBoardChanged: (projectId: string, board: BoardSettings) => void;
};
type BoardState = { projectId: string; board?: BoardSettings; loading: boolean; error: string };

/** Placement writes deliberately never submit body/comment drafts. */
export function IssuePlacementControls({ issue, board: knownBoard, disabled = false, onBusyChange, onMoved, onBoardChanged }: Props) {
  const { projects, refresh, workspace, user } = useWorkspace();
  const ownIssue = issue.authorId === user.id;
  const canMoveUnassigned = canCreateProjectsInWorkspace(workspace) || ownIssue && canCreateInWorkspace(workspace);
  const destinations = projects.filter(item => !item.archivedAt && (item.access === "full" || ownIssue && canCreateIssues(item.access)));
  const project = projects.find((item) => item.id === issue.projectId);
  const [projectOpen, setProjectOpen] = useState(false);
  const [laneOpen, setLaneOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<BoardState | null>(null);
  const submitting = useRef(false);
  const loadGeneration = useRef(0);
  const loadController = useRef<AbortController | null>(null);
  const forceReload = useRef(false);
  const mounted = useRef(true);
  const currentIssue = useRef(issue);
  currentIssue.current = issue;
  const busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  const board = loaded?.projectId === issue.projectId ? loaded.board : knownBoard;
  const loading = !!project && (loaded?.projectId !== project.id ? !knownBoard : loaded.loading);
  const loadError = loaded?.projectId === issue.projectId ? loaded.error : "";
  const card = board?.cards.find((item) => item.issueId === issue.id);
  const lanes = board ? orderedLanes(board.lanes, board.customLanes, board.laneLabels) : [];
  const laneLabel = card ? board?.laneLabels?.[card.lane] || [...LANES, ...(board?.customLanes || [])].find((lane) => lane.value === card.lane)?.label || card.lane : "No project board lane";
  const readOnly = issue.access !== "full" || !!project?.archivedAt || (!!issue.projectId && !project);
  const locked = disabled || busy || readOnly;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      loadController.current?.abort();
      if (submitting.current) busyCallback.current?.(false);
    };
  }, []);

  useEffect(() => {
    const generation = ++loadGeneration.current;
    loadController.current?.abort();
    if (!project) { setLoaded(null); return; }
    const reload = forceReload.current;
    forceReload.current = false;
    if (knownBoard && !reload) {
      setLoaded({ projectId: project.id, board: knownBoard, loading: false, error: "" });
      return;
    }
    const controller = new AbortController();
    loadController.current = controller;
    const projectId = project.id;
    setLoaded({ projectId, loading: true, error: "" });
    api<{ board: BoardSettings }>(`/api/projects/${encodeURIComponent(project.slug)}/board`, { signal: controller.signal })
      .then(({ board }) => {
        if (!controller.signal.aborted && generation === loadGeneration.current)
          setLoaded({ projectId, board, loading: false, error: "" });
      })
      .catch((cause) => {
        if (!controller.signal.aborted && generation === loadGeneration.current)
          setLoaded({ projectId, loading: false, error: `Could not load project board lanes: ${message(cause)}` });
      });
    return () => controller.abort();
  }, [project?.id, project?.slug, knownBoard, retry]);

  useEffect(() => {
    setProjectOpen(false);
    setLaneOpen(false);
    setError("");
    setWarning("");
  }, [issue.id, issue.projectId]);

  async function change(kind: "project" | "lane", value: string) {
    if (submitting.current || locked) return;
    if (kind === "project" && !value && !canMoveUnassigned) return;
    if (kind === "project" && (value === (issue.projectId || "") || (value && !destinations.some((item) => item.id === value)))) return;
    if (kind === "lane" && (issue.state === "draft" || !project || !board || loading || value === (card?.lane || "") || (value && !board.lanes.includes(value)))) return;
    submitting.current = true;
    setBusy(true);
    busyCallback.current?.(true);
    setError("");
    setWarning("");
    // A GET started before this write must not put the old lane back afterwards.
    ++loadGeneration.current;
    loadController.current?.abort();
    let saved = false;
    const source = { id: issue.id, projectId: issue.projectId };
    const stillCurrent = () => mounted.current && currentIssue.current.id === source.id && currentIssue.current.projectId === source.projectId;
    try {
      if (kind === "project") {
        let result: { issue: Issue };
        try {
          result = await api<{ issue: Issue }>(`/api/issues/${issue.id}`, {
            method: "PATCH", body: JSON.stringify({ projectId: value || null }),
          });
        } catch (cause) {
          if (stillCurrent()) setError(`Could not change project: ${message(cause)}. Select the project again to retry.`);
          return;
        }
        saved = true;
        if (stillCurrent()) {
          setProjectOpen(false);
          onMoved(result.issue);
        }
      } else {
        let result: { board: BoardSettings };
        const path = `/api/projects/${encodeURIComponent(project!.slug)}/board/issues`;
        try {
          result = await api<{ board: BoardSettings }>(value ? path : `${path}/${issue.id}`, value ? {
            method: "PUT", body: JSON.stringify({ issueIds: [issue.id], lane: value }),
          } : { method: "DELETE" });
        } catch (cause) {
          if (stillCurrent()) setError(`Could not change project board lane: ${message(cause)}. Select the lane again to retry.`);
          return;
        }
        saved = true;
        if (stillCurrent()) {
          setLoaded({ projectId: project!.id, board: result.board, loading: false, error: "" });
          setLaneOpen(false);
          onBoardChanged(project!.id, result.board);
        }
      }
      // A successful mutation is not retryable just because counts failed to load.
      try { await refresh(); }
      catch (cause) {
        if (mounted.current && currentIssue.current.id === source.id)
          setWarning(`Placement saved, but workspace counts could not refresh: ${message(cause)}`);
      }
    } finally {
      submitting.current = false;
      if (mounted.current) {
        setBusy(false);
        busyCallback.current?.(false);
        // A failed project write may have cancelled the initial board GET.
        if (!saved && loading && stillCurrent()) setRetry((value) => value + 1);
      }
    }
  }

  return <div className="issue-placement-controls" aria-busy={busy}>
    <div className="issue-placement-pickers">
      <div className="issue-field"><span className="issue-field-label">Project</span>
      <Popover.Root open={projectOpen} onOpenChange={(open) => !submitting.current && setProjectOpen(open)}>
        <Popover.Trigger asChild>
          <button type="button" className="issue-placement-trigger" aria-label="Change project" disabled={locked} title={readOnly ? "This project is read-only" : project?.name || "No project"}>
            <FolderKanban size={14} strokeWidth={1.85} className="placement-icon" aria-hidden="true" />
            <span>{project?.name || (issue.projectId ? "Project unavailable" : "No project")}</span><ChevronDown size={14} className="placement-chevron" aria-hidden="true" />
          </button>
        </Popover.Trigger>
        <Popover.Portal><Popover.Content className="issue-placement-popover" align="start" sideOffset={6} collisionPadding={12} aria-label="Choose project">
          <SearchableSelect label="Project" value={issue.projectId || ""} disabled={locked}
            onChange={(value) => { if (value === (issue.projectId || "")) setProjectOpen(false); else void change("project", value); }}
            options={[
              ...(canMoveUnassigned || !issue.projectId ? [{ value: "", label: "No project", disabled: !canMoveUnassigned }] : []),
              ...(project && !destinations.some(item => item.id === project.id) ? [{ value: project.id, label: project.name, disabled: true }] : []),
              ...destinations.map(item => ({ value: item.id, label: item.name })),
            ]} />
          <p>Choosing a project immediately removes placement on the previous project’s board. It does not add the issue to the new board. Unsaved drafts are preserved.</p>
        </Popover.Content></Popover.Portal>
      </Popover.Root></div>
      <div className="issue-field"><span className="issue-field-label">Board lane</span>
      {issue.state === "draft" ? <span className="muted">Publish before adding to a board.</span> : <Popover.Root open={laneOpen} onOpenChange={(open) => !submitting.current && setLaneOpen(open)}>
        <Popover.Trigger asChild>
          <button type="button" className="issue-placement-trigger" aria-label="Change project board lane" disabled={locked || !project} title={!project ? "Choose a project first" : readOnly ? "This project is read-only" : `Lane: ${laneLabel}`}>
            <Columns3 size={14} strokeWidth={1.85} className="placement-icon" aria-hidden="true" />
            <span>{loading ? "Loading…" : loadError ? "Unavailable" : card ? laneLabel : "No lane"}</span><ChevronDown size={14} className="placement-chevron" aria-hidden="true" />
          </button>
        </Popover.Trigger>
        <Popover.Portal><Popover.Content className="issue-placement-popover" align="start" sideOffset={6} collisionPadding={12} aria-label="Choose project board lane">
          {loading && <p role="status">Loading project board lanes…</p>}
          <ErrorNotice error={loadError} />
          {board && <>
            <SearchableSelect label="Project board lane" value={card?.lane || ""} disabled={locked || loading || (!lanes.length && !card)}
              onChange={(value) => { if (value === (card?.lane || "")) setLaneOpen(false); else void change("lane", value); }}
              options={[
                { value: "", label: "No project board lane" },
                ...(card && !lanes.some(lane => lane.value === card.lane) ? [{ value: card.lane, label: `${laneLabel} (hidden)`, disabled: true }] : []),
                ...lanes,
              ]} />
            <p>Changes project board placement immediately{issue.state === "closed" ? "; the issue stays closed" : ""}. Configured lane triggers may change issue state, tags, comments and related placement using your access. Unsaved drafts are preserved.</p>
            {!lanes.length && <p>No visible lanes. Show a lane on this project’s board first.</p>}
          </>}
          {(loadError || error || (board && !lanes.length)) && <Button type="button" variant="secondary" disabled={locked || loading} onClick={() => { forceReload.current = true; setRetry((value) => value + 1); }}>Retry loading project board lanes</Button>}
        </Popover.Content></Popover.Portal>
      </Popover.Root>}</div>
    </div>
    <ErrorNotice error={error} />
    {warning && <p className="issue-placement-warning" role="status">{warning}</p>}
  </div>;
}
