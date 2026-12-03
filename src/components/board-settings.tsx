import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ChevronDown, ChevronUp, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import {
  LANES,
  type BoardLane,
  type BoardSettings,
  type BoardProjectSyncConfig,
  type Lane,
  type Project,
} from "../../shared/types";
import { moveLaneTo, orderedLanes } from "../../shared/board";
import { boardProjectSyncs, mapBoardProjectSyncs, mirroredLanes, withoutMirroredProjectMoves, type MirroredLaneTriggerChange } from "../../shared/board-project-sync";
import { isLaneName } from "../../shared/lane-names";
import { api, message } from "../lib/api";
import { Tooltip } from "./ui/tooltip";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import { BoardLaneDialog } from "./board-lane-menu";
import { LaneTriggersEditor, ProjectSyncEditor, triggerValidation } from "./board-automation";

export type BoardLaneChanges = Pick<BoardSettings, "lanes" | "customLanes" | "laneLabels" | "laneTriggers"> & { deletedLanes: Lane[]; projectSync?: BoardProjectSyncConfig };

type Direction = "up" | "down";

export function BoardSettingsDialog({
  slug,
  settings,
  hiddenLanes,
  onHiddenLanesChange,
  readOnly,
  onSaved,
  onClose,
  onClosed,
}: {
  slug: string;
  settings: BoardSettings;
  hiddenLanes: Lane[];
  onHiddenLanesChange: (lanes: Lane[]) => void;
  readOnly: boolean;
  onSaved: (settings: BoardSettings) => void;
  onClose: () => void;
  onClosed: () => void;
}) {
  return <BoardLaneSettingsDialog settings={settings} hiddenLanes={hiddenLanes}
    onHiddenLanesChange={onHiddenLanesChange} readOnly={readOnly}
    onClose={onClose} onClosed={onClosed}
    onSave={async (changes) => {
      const result = await api<{ board: BoardSettings }>(
        `/api/projects/${encodeURIComponent(slug)}/board`,
        { method: "PATCH", body: JSON.stringify(changes) },
      );
      onSaved(result.board);
    }} />;
}

/** Shared lane editor. The caller owns persistence and private/shared placement semantics. */
export function BoardLaneSettingsDialog({
  settings, hiddenLanes, onHiddenLanesChange, readOnly, disabled = false,
  privateBoard = false, workspaceBoard = false, projects = [], projectSync: initialProjectSync = null, onSave, onClose, onClosed,
}: {
  settings: BoardSettings;
  hiddenLanes: Lane[];
  onHiddenLanesChange: (lanes: Lane[]) => void;
  readOnly: boolean;
  disabled?: boolean;
  privateBoard?: boolean;
  workspaceBoard?: boolean;
  projects?: Project[];
  projectSync?: BoardProjectSyncConfig;
  onSave: (changes: BoardLaneChanges) => void | Promise<void>;
  onClose: () => void;
  onClosed: () => void;
}) {
  const [lanes, setLanes] = useState(settings.lanes);
  const [customLanes, setCustomLanes] = useState(settings.customLanes);
  const [laneLabels, setLaneLabels] = useState(settings.laneLabels ?? {});
  const [laneTriggers, setLaneTriggers] = useState(settings.laneTriggers ?? {});
  const [projectSync, setProjectSync] = useState(initialProjectSync);
  const [superseded, setSuperseded] = useState<MirroredLaneTriggerChange[]>([]);
  function changeProjectSync(next: BoardProjectSyncConfig) {
    // Lanes that now mirror project-board lanes move entering issues there themselves,
    // so their staged project-board moves are superseded. Cancel discards both.
    const { laneTriggers: allowed, changes } = withoutMirroredProjectMoves(laneTriggers, next);
    if (changes.length) {
      setLaneTriggers(allowed);
      setSuperseded(current => [...current, ...changes]);
    }
    setProjectSync(next);
  }
  const [syncValid, setSyncValid] = useState(!boardProjectSyncs(initialProjectSync).length);
  const savedBoard = privateBoard || workspaceBoard;
  const [deletedLanes, setDeletedLanes] = useState<Lane[]>([]);
  const [laneDialog, setLaneDialog] = useState<{ lane: BoardLane; kind: "rename" | "remove" } | null>(null);
  const laneList = useRef<HTMLOListElement>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const idPrefix = useId();
  const hiddenHeading = useRef<HTMLHeadingElement>(null);
  const hidden = orderedLanes(lanes, customLanes, laneLabels)
    .filter((lane) => hiddenLanes.includes(lane.value));
  const refocus = useRef<{ lane: Lane; direction: Direction } | null>(null);
  const definitions = orderedLanes([...LANES, ...customLanes].map((lane) => lane.value), customLanes, laneLabels);
  const laneName = (value: Lane) => definitions.find((lane) => lane.value === value)?.label ?? value;
  const visible = orderedLanes(lanes, customLanes, laneLabels);
  const available = definitions.filter((lane) => !lanes.includes(lane.value) && !deletedLanes.includes(lane.value));
  const invalidName = !!name && !isLaneName(name);
  const duplicate = definitions.some(
    (lane) => lane.label.toLowerCase() === name.trim().toLowerCase(),
  );
  const moveId = (lane: Lane, direction: Direction) =>
    `${idPrefix}-move-${direction}-${lane}`;

  // Reordering can detach the focused button from the document, so keep
  // keyboard focus on the moved lane's button. Edge buttons use aria-disabled
  // rather than disabled so focus stays put and repeated presses are no-ops.
  useLayoutEffect(() => {
    const target = refocus.current;
    if (!target) return;
    refocus.current = null;
    document.getElementById(moveId(target.lane, target.direction))?.focus();
  });

  function moveLane(lane: BoardLane, direction: Direction) {
    const index = lanes.indexOf(lane.value) + (direction === "up" ? -1 : 1);
    if (index < 0 || index >= lanes.length) return;
    refocus.current = { lane: lane.value, direction };
    setLanes(moveLaneTo(lanes, lane.value, index));
    setAnnouncement(
      `${lane.label} moved to position ${index + 1} of ${lanes.length}.`,
    );
  }

  function showLane(lane?: BoardLane) {
    onHiddenLanesChange(lane ? hiddenLanes.filter((value) => value !== lane.value) : []);
    hiddenHeading.current?.focus();
    const view = workspaceBoard ? "this workspace board" : "your view";
    setAnnouncement(lane ? `${lane.label} is no longer hidden from ${view}.` : `All lanes are no longer hidden from ${view}.`);
  }

  function createLane() {
    if (!isLaneName(name) || duplicate || customLanes.length >= 30 || busy || readOnly || disabled) return;
    const lane = { value: `custom_${crypto.randomUUID()}`, label: name.trim() };
    setCustomLanes((current) => [...current, lane]);
    setLanes((current) => [...current, lane.value]);
    setName("");
    setError("");
  }

  async function editLane(lane: BoardLane, label?: string) {
    if (busy || readOnly || disabled) throw new Error("Lane editing is unavailable.");
    if (label !== undefined) {
      if (!isLaneName(label) || definitions.some((item) => item.value !== lane.value && item.label === label)) {
        throw new Error("Use a unique lane name starting with a lowercase letter, with lowercase letters, numbers and single dashes (up to 60 characters).");
      }
      setLaneLabels((current) => ({ ...current, [lane.value]: label }));
      setAnnouncement(`${lane.label} will be renamed to ${label} when you save.`);
      return;
    }
    if (lanes.length === 1 && lanes.includes(lane.value)) throw new Error("Keep at least one lane.");
    const template = LANES.find((item) => item.value === lane.value);
    if (template && definitions.some((item) => item.value !== lane.value && item.label === template.label)) {
      throw new Error(`Rename the other ${template.label} lane before deleting this default lane.`);
    }
    setLanes((current) => current.filter((value) => value !== lane.value));
    setCustomLanes((current) => current.filter((item) => item.value !== lane.value));
    setLaneLabels((current) => {
      const next = { ...current };
      delete next[lane.value];
      return next;
    });
    setLaneTriggers((current) => {
      const next = { ...current };
      delete next[lane.value];
      return next;
    });
    setProjectSync(current => mapBoardProjectSyncs(current, sync => ({ ...sync,
      laneMapping: Object.fromEntries(Object.entries(sync.laneMapping).filter(([, destination]) => destination !== lane.value)),
    })));
    // New lanes have never been persisted and need no server-side deletion.
    if ([...LANES, ...settings.customLanes].some((item) => item.value === lane.value)) {
      setDeletedLanes((current) => [...current, lane.value]);
    }
    setAnnouncement(`${lane.label} will be deleted when you save. Its issues will move to the first remaining lane.`);
  }

  function laneActions(lane: BoardLane) {
    return <span className="lane-order-buttons">
      <Tooltip content="Rename lane"><button type="button" className="icon-button"
        id={`${idPrefix}-rename-${lane.value}`} aria-label={`Rename ${lane.label} lane`}
        onClick={() => setLaneDialog({ lane, kind: "rename" })}><Pencil size={16} /></button></Tooltip>
      <Tooltip content={lanes.length === 1 && lanes.includes(lane.value) ? "Keep at least one lane" : "Delete lane (keeps its issues)"}><button
        type="button" className="icon-button" id={`${idPrefix}-remove-${lane.value}`}
        aria-label={`Delete ${lane.label} lane`} disabled={lanes.length === 1 && lanes.includes(lane.value)}
        onClick={() => setLaneDialog({ lane, kind: "remove" })}><Trash2 size={16} /></button></Tooltip>
    </span>;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lanes.length || busy || readOnly || disabled || (savedBoard && !syncValid)) return;
    const validation = triggerValidation(laneTriggers, savedBoard ? new Set(mirroredLanes(projectSync).keys()) : undefined);
    if (validation) { setError(validation); return; }
    setBusy(true);
    setError("");
    try {
      await onSave({ lanes, customLanes, laneLabels, laneTriggers, deletedLanes, ...(savedBoard ? { projectSync } : {}) });
      onClose();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <><Modal
      title="Manage lanes"
      description={workspaceBoard
        ? "All workspace members can manage these lanes. Lane order, triggers, sync and visibility are shared."
        : privateBoard
        ? "Manage your private lanes, ordered triggers and one-way project sync."
        : readOnly
          ? "Only the project's owner and editors can manage shared lanes on an active board. You can still restore lanes hidden from your view."
          : "Manage shared board lanes and restore lanes hidden only for you."}
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      onCloseAutoFocus={(event) => { event.preventDefault(); onClosed(); }}
      className="board-settings-dialog"
    >
      <form className="form-stack" onSubmit={save}>
        <section aria-labelledby={`${idPrefix}-hidden-lanes`}>
          <h3 id={`${idPrefix}-hidden-lanes`} ref={hiddenHeading} tabIndex={-1} className="field-label">
            Hidden lanes ({hidden.length})
          </h3>
          <p className="settings-help muted">
            {workspaceBoard ? "Hidden for everyone in this workspace board." : "Hidden only for you."} Showing a lane takes effect immediately without changing its issues or order.
          </p>
          {hidden.length > 0 ? <div className="available-lane-buttons">
            {hidden.map((lane) => <Button key={lane.value} type="button" variant="secondary" disabled={busy || disabled}
              onClick={() => showLane(lane)}>
              <Eye size={14} /> Show {lane.label}
            </Button>)}
            <Button type="button" variant="secondary" disabled={busy || disabled} onClick={() => showLane()}>Show all lanes</Button>
          </div> : <p className="settings-help muted">No lanes are hidden from {workspaceBoard ? "this workspace board" : "your view"}.</p>}
        </section>
        <p className="sr-only" role="status">{announcement}</p>
        <fieldset disabled={busy || readOnly || disabled} className="board-settings-fields">
          <legend className="field-label">Board lanes</legend>
          <ol className="lane-management-list" ref={laneList} tabIndex={-1} aria-label="Board lanes">
            {visible.map((lane, index) => (
              <li className="lane-management-row" key={lane.value}>
                <span className={`lane-dot ${lane.value}`} />
                <span className="lane-name">{lane.label}</span>
                <span className="muted lane-issue-count">
                  {settings.cards.filter((card) => (deletedLanes.includes(card.lane) ? lanes[0] : card.lane) === lane.value).length} issues
                </span>
                <span className="lane-order-buttons">
                  <Tooltip content="Move up (further left on the board)"><button
                    type="button"
                    id={moveId(lane.value, "up")}
                    className="icon-button"
                    aria-label={`Move ${lane.label} lane up`}
                    aria-disabled={index === 0 || undefined}
                    onClick={() => moveLane(lane, "up")}
                  >
                    <ChevronUp size={16} />
                  </button></Tooltip>
                  <Tooltip content="Move down (further right on the board)"><button
                    type="button"
                    id={moveId(lane.value, "down")}
                    className="icon-button"
                    aria-label={`Move ${lane.label} lane down`}
                    aria-disabled={index === visible.length - 1 || undefined}
                    onClick={() => moveLane(lane, "down")}
                  >
                    <ChevronDown size={16} />
                  </button></Tooltip>
                </span>
                {laneActions(lane)}
              </li>
            ))}
          </ol>
          <p className="settings-help muted">
            The board shows lanes left to right in this order. Deleted lanes' issues move to the first remaining lane; no issues are deleted.
            {" "}{workspaceBoard ? "Changes apply to everyone in this workspace board" : privateBoard ? "Changes are private" : "Changes are shared with your team"} when you save.
            {" "}Use Hide in a lane's menu to change only visibility. Keep at least one lane.
            {" "}Deleted custom lanes cannot be restored. Default lanes can be added again with their original names, without restoring their former cards.
          </p>
          {available.length > 0 && (
            <section className="available-lanes" aria-label="Available lanes">
              <h3 className="field-label">Add an existing lane</h3>
              <div className="available-lane-buttons">
                {available.map((lane) => (
                  <div className="available-lane" key={lane.value}><Button
                    type="button"
                    variant="secondary"
                    aria-label={`Add ${lane.label} lane`}
                    onClick={() => setLanes((current) => [...current, lane.value])}
                  >
                    <Plus size={14} /> {lane.label}
                  </Button>
                  {laneActions(lane)}</div>
                ))}
              </div>
            </section>
          )}
          <div>
            <label htmlFor="new-lane-name">Create a new lane</label>
            <div className="new-lane-form">
              <input
                id="new-lane-name"
                placeholder="e.g. in-review"
                pattern="[a-z][a-z0-9]*(-[a-z0-9]+)*"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={60}
                value={name}
                disabled={customLanes.length >= 30}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    createLane();
                  }
                }}
                aria-invalid={invalidName || duplicate || undefined}
                aria-describedby={duplicate ? "lane-name-error" : "lane-name-help"}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={createLane}
                disabled={!isLaneName(name) || duplicate || customLanes.length >= 30}
              >
                <Plus size={15} /> Create lane
              </Button>
            </div>
            <p id="lane-name-help" className="settings-help muted">Start with a lowercase letter; use lowercase letters, numbers, and single dashes, like in-review (up to 60 characters).</p>
            {duplicate && <p id="lane-name-error" className="settings-help" role="alert">A lane with this name already exists.</p>}
            {customLanes.length >= 30 && <p className="settings-help muted">This board has reached the limit of 30 custom lanes.</p>}
          </div>
          {savedBoard && <ProjectSyncEditor value={projectSync} projects={projects} lanes={visible} onChange={changeProjectSync} onValidityChange={setSyncValid} />}
          {superseded.length > 0 && <p role="status" className="settings-help">
            Lanes that now mirror project-board lanes already move their issues on project boards, so their project-board actions were changed: {superseded.map(change =>
              `${laneName(change.lane)}: ${change.after ? "Move related issues now moves them only on this board" : "Move on project boards was removed"}`).join("; ")}. Cancel keeps the saved actions.
          </p>}
          <LaneTriggersEditor lanes={visible} triggers={laneTriggers} savedBoard={savedBoard} mirrored={savedBoard ? new Set(mirroredLanes(projectSync).keys()) : undefined}
            disabled={busy || readOnly || disabled} onChange={setLaneTriggers} />
        </fieldset>
        <ErrorNotice error={error} />
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            {readOnly ? "Close" : "Cancel"}
          </Button>
          {!readOnly && <Button disabled={busy || disabled || !lanes.length || (savedBoard && !syncValid)}>
            {busy ? "Saving…" : "Save board"}
          </Button>}
        </div>
      </form>
    </Modal>
    {laneDialog && <BoardLaneDialog key={`${laneDialog.kind}:${laneDialog.lane.value}`}
      lane={laneDialog.lane} kind={laneDialog.kind} privateBoard={privateBoard} workspaceBoard={workspaceBoard}
      staged disabled={busy || readOnly || disabled}
      onSave={(label) => editLane(laneDialog.lane, label)}
      onClose={() => setLaneDialog(null)}
      onClosed={() => (document.getElementById(`${idPrefix}-${laneDialog.kind}-${laneDialog.lane.value}`) ?? laneList.current)?.focus()} />}
    </>
  );
}
