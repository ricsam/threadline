import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Link2, Plus, Trash2 } from "lucide-react";
import type { BoardLane, BoardLaneAction, BoardProjectSyncConfig, BoardSettings, Project } from "../../shared/types";
import { boardProjectSyncs, exactLaneMapping, mapBoardProjectSyncs, MAX_BOARD_SYNC_PROJECTS, mirroredLanes, movesOnProjectBoards } from "../../shared/board-project-sync";
import { orderedLanes } from "../../shared/board";
import { isLabel } from "../../shared/hashtag-matches";
import { api, message } from "../lib/api";
import { useWorkspace } from "../lib/workspace";
import { useProjectTags } from "../lib/issue-tags";
import { RichEditor } from "./rich-editor";
import { Button, ErrorNotice } from "./ui/primitives";
import "./board-automation.css";

const actionLabels: Record<BoardLaneAction["type"], string> = {
  close: "Close issues", reopen: "Reopen issues", addTags: "Add tags", removeTags: "Remove tags",
  comment: "Post a comment", moveRelated: "Move related issues", moveToProject: "Move on project boards",
};
function newAction(type: BoardLaneAction["type"]): BoardLaneAction {
  switch (type) {
    case "addTags": case "removeTags": return { type, tags: [] };
    case "comment": return { type, body: "" };
    case "moveRelated": return { type, relation: "children", transitive: false, scope: "current" };
    case "moveToProject": return { type, lane: "" };
    default: return { type };
  }
}
export function triggerValidation(triggers: Record<string, BoardLaneAction[]>, mirrored: ReadonlySet<string> = new Set()): string {
  if (Object.values(triggers).some(actions => actions.length > 20)) return "Use at most 20 actions per lane.";
  for (const [lane, actions] of Object.entries(triggers)) for (const action of actions) {
    if (mirrored.has(lane) && movesOnProjectBoards(action))
      return "Lanes that mirror project-board lanes already move their issues on project boards. Remove their “Move on project boards” actions and move related issues only on this board.";
    if ((action.type === "addTags" || action.type === "removeTags") &&
      (!action.tags.length || action.tags.length > 30 || action.tags.some(tag => !isLabel(tag) || tag.length > 50)))
      return "Each tag action needs 1–30 valid tags, up to 50 characters each (for example #bug #needs-review).";
    if (action.type === "comment" && !action.body.trim()) return "Enter text for each comment action.";
    if (action.type === "comment" && action.body.length > 100000) return "Each comment action must be 100,000 characters or fewer.";
    if (action.type === "moveToProject" && !action.lane.trim()) return "Choose a project lane for each project-board action.";
    if (action.type === "moveRelated" && action.scope !== "current" && !action.projectLane?.trim())
      return "Choose a project lane for related issues moved on project boards.";
  }
  return "";
}

function TagsInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState(tags.map(tag => `#${tag}`).join(" "));
  return <label>Tags
    <input value={text} placeholder="#bug #needs-review" onChange={event => {
      setText(event.target.value);
      onChange([...new Set(event.target.value.trim().split(/\s+/).filter(Boolean).map(tag => tag.replace(/^#/, "")))]);
    }} />
    <small className="muted">Separate tags with spaces. Use lowercase letters, numbers and single hyphens.</small>
  </label>;
}

/** All inputs only change the enclosing lane editor's staged state. */
export function LaneTriggersEditor({ lanes, triggers, savedBoard, mirrored = new Set(), disabled = false, onChange }: {
  lanes: BoardLane[]; triggers: Record<string, BoardLaneAction[]>; savedBoard: boolean;
  /** Saved lanes that mirror project-board lanes through project sync. */
  mirrored?: ReadonlySet<string>;
  disabled?: boolean;
  onChange: (triggers: Record<string, BoardLaneAction[]>) => void;
}) {
  const { users } = useWorkspace();
  const tags = useProjectTags(undefined);
  const id = useId();
  const [announcement, setAnnouncement] = useState("");
  // Stable local identities preserve focus and tag-input drafts when actions move.
  const identities = useRef(new WeakMap<BoardLaneAction, string>());
  const nextIdentity = useRef(0);
  const keyFor = (action: BoardLaneAction) => {
    let key = identities.current.get(action);
    if (!key) { key = `${id}-${nextIdentity.current++}`; identities.current.set(action, key); }
    return key;
  };
  const setActions = (lane: string, actions: BoardLaneAction[]) => {
    const next = { ...triggers };
    if (actions.length) next[lane] = actions;
    else delete next[lane];
    onChange(next);
  };
  return <section className="board-automation" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`} className="field-label">Lane triggers</h3>
    <p className="board-automation-warning"><strong>Triggers change real issues.</strong> Actions run in order when a user moves or adds a card to a lane, using that user’s access—not the settings author’s. Closing, tags, comments and project-board moves affect everyone who can see those issues.</p>
    <p className="settings-help muted">Move related issues first to include them in subsequent actions (for example, move children, then close). Automatic and related moves do not run another lane’s triggers. Saving settings does not run triggers on existing cards.</p>
    {savedBoard && mirrored.size > 0 && <p className="settings-help muted">Lanes marked <strong>mirrors project boards</strong> already move entering issues to their mapped project-board lanes, so their actions cannot also move issues on project boards. Related issues moved into such a lane on this board follow to their project boards too.</p>}
    <p className="sr-only" role="status">{announcement}</p>
    {lanes.map(lane => {
      const actions = triggers[lane.value] ?? [];
      const mirror = savedBoard && mirrored.has(lane.value);
      return <details className="lane-trigger-section" key={lane.value}>
        <summary>{lane.label} <span className="muted">· {actions.length} action{actions.length === 1 ? "" : "s"}{mirror ? " · mirrors project boards" : ""}</span></summary>
        {mirror && <p className="settings-help muted lane-trigger-mirror"><Link2 size={13} aria-hidden="true" /> Cards entering {lane.label} also move their issues to the mapped lane on their project boards, using the mover’s issue access. Move on project boards is unavailable here.</p>}
        <ol className="lane-trigger-list" aria-label={`${lane.label} trigger actions`}>
          {actions.map((action, index) => {
            const update = (next: BoardLaneAction) => {
              identities.current.set(next, keyFor(action));
              setActions(lane.value, actions.map((item, position) => position === index ? next : item));
            };
            const move = (direction: -1 | 1) => {
              const destination = index + direction;
              if (destination < 0 || destination >= actions.length) return;
              const reordered = [...actions];
              [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
              setActions(lane.value, reordered);
              setAnnouncement(`${actionLabels[action.type]} moved to position ${destination + 1} in ${lane.label}.`);
            };
            return <li className="lane-trigger-action" key={keyFor(action)}>
              <div className="lane-trigger-action-heading">
                <strong>Action {index + 1}</strong>
                <div className="lane-order-buttons">
                  <button type="button" className="icon-button" aria-label={`Move action ${index + 1} up in ${lane.label}`} aria-disabled={index === 0 || undefined} onClick={() => move(-1)}><ChevronUp size={16} /></button>
                  <button type="button" className="icon-button" aria-label={`Move action ${index + 1} down in ${lane.label}`} aria-disabled={index === actions.length - 1 || undefined} onClick={() => move(1)}><ChevronDown size={16} /></button>
                  <button type="button" className="icon-button" aria-label={`Remove action ${index + 1} from ${lane.label}`} onClick={() => {
                    setActions(lane.value, actions.filter((_, position) => position !== index));
                    setAnnouncement(`Action ${index + 1} removed from ${lane.label}.`);
                    requestAnimationFrame(() => document.getElementById(`${id}-add-${lane.value}`)?.focus());
                  }}><Trash2 size={16} /></button>
                </div>
              </div>
              <label>Action
                <select value={action.type} onChange={event => update(newAction(event.target.value as BoardLaneAction["type"]))}>
                  {Object.entries(actionLabels).filter(([type]) => type !== "moveToProject" || savedBoard && (!mirror || action.type === type)).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                </select>
              </label>
              {(action.type === "addTags" || action.type === "removeTags") && <TagsInput key={action.type} tags={action.tags} onChange={tags => update({ ...action, tags })} />}
              {action.type === "comment" && <div className="lane-trigger-comment" role="group" aria-label={`Comment for action ${index + 1} in ${lane.label}`} inert={disabled}>
                <span className="field-label">Comment (Markdown)</span>
                <RichEditor
                  value={action.body}
                  onChange={body => update({ ...action, body })}
                  placeholder="Write a comment…"
                  ariaLabel={`Comment for action ${index + 1} in ${lane.label}`}
                  minimal
                  mentionUsers={users}
                  existingTags={tags}
                />
              </div>}
              {action.type === "moveRelated" && <>
                <label>Related issues<select value={action.relation} onChange={event => update({ ...action, relation: event.target.value as typeof action.relation })}>
                  <option value="children">Children (dependencies)</option><option value="parents">Parents (dependents)</option><option value="both">Children and parents</option>
                </select></label>
                <label className="checkbox-option"><input type="checkbox" checked={action.transitive} onChange={event => update({ ...action, transitive: event.target.checked })} />Include indirect relationships (transitive)</label>
                {savedBoard && <label>Move related issues on<select value={action.scope} onChange={event => {
                  const scope = event.target.value as typeof action.scope;
                  const { projectLane, ...rest } = action;
                  update({ ...rest, scope, ...(scope !== "current" && projectLane !== undefined ? { projectLane } : {}) });
                }}>
                  <option value="current">This saved board</option>
                  {(!mirror || action.scope !== "current") && <><option value="project">Their project boards</option><option value="both">This board and their project boards</option></>}
                </select></label>}
                {savedBoard && action.scope !== "current" && <label>Project lane name or value<input value={action.projectLane ?? ""} onChange={event => update({ ...action, projectLane: event.target.value })} placeholder="e.g. done" /></label>}
                <small className="muted">{mirror ? "This-board moves add related cards to this lane; like other entering cards, they also move to their mapped project-board lanes." : savedBoard ? "This-board moves add related cards to this lane. Project moves use each issue’s own project and require an exact active lane name or stable value." : "Moves related issues on this project board into this lane."} Subsequent actions also apply to the original issue and the related issues.</small>
              </>}
              {action.type === "moveToProject" && <label>Project lane name or value<input value={action.lane} onChange={event => update({ ...action, lane: event.target.value })} placeholder="e.g. done" />
                <small className="muted">Moves each issue on its own project board; it does not change its project. Use an exact active lane display name or stable value. Missing or ambiguous lanes and insufficient access reject the move.</small>
              </label>}
            </li>;
          })}
        </ol>
        <Button id={`${id}-add-${lane.value}`} type="button" variant="secondary" disabled={actions.length >= 20} onClick={() => setActions(lane.value, [...actions, newAction("close")])}><Plus size={14} /> Add action to {lane.label}</Button>
      </details>;
    })}
  </section>;
}

export function ProjectSyncEditor({ value, projects, lanes, onChange, onValidityChange }: {
  value: BoardProjectSyncConfig; projects: Project[]; lanes: BoardLane[];
  onChange: (value: BoardProjectSyncConfig) => void; onValidityChange: (valid: boolean) => void;
}) {
  const id = useId();
  const syncs = boardProjectSyncs(value);
  type Source = { lanes: BoardLane[]; error: string };
  const [loaded, setLoaded] = useState<{ key: string; sources: Record<string, Source> }>({ key: "", sources: {} });
  const [retry, setRetry] = useState(0);
  const autoMatchProjects = useRef(new Set<string>());
  // Mapping edits do not reload sources. One request cohort and one staged update
  // prevent simultaneously loaded projects from overwriting each other's maps.
  const sourceKey = JSON.stringify(syncs.flatMap(sync => {
    const project = projects.find(item => item.id === sync.projectId);
    return project ? [{ id: project.id, slug: project.slug, workspaceSlug: project.workspaceSlug }] : [];
  }));
  const loadKey = `${retry}:${sourceKey}`;
  useEffect(() => {
    const controller = new AbortController();
    const selected = JSON.parse(sourceKey) as Pick<Project, "id" | "slug" | "workspaceSlug">[];
    Promise.all(selected.map(async project => {
      try {
        const { board } = await api<{ board: BoardSettings }>(`/api/projects/${encodeURIComponent(project.slug)}/board`, {
          headers: { "X-Workspace-Slug": project.workspaceSlug }, signal: controller.signal,
        });
        return [project.id, { lanes: orderedLanes(board.lanes, board.customLanes, board.laneLabels), error: "" }] as const;
      } catch (cause) {
        return [project.id, { lanes: [], error: message(cause) }] as const;
      }
    })).then(entries => {
      if (!controller.signal.aborted) setLoaded({ key: loadKey, sources: Object.fromEntries(entries) });
    });
    return () => controller.abort();
  }, [sourceKey, loadKey]);
  const ready = loaded.key === loadKey;
  const exactMapping = (sourceLanes: BoardLane[]) => exactLaneMapping(sourceLanes, lanes);
  useEffect(() => {
    if (!ready) return;
    let changed = false;
    const next = mapBoardProjectSyncs(value, sync => {
      const source = loaded.sources[sync.projectId];
      // Unavailable sources remain intact; saving another project's mappings
      // must not require access to, or discard, this source's configuration.
      if (!source || source.error) return sync;
      if (autoMatchProjects.current.delete(sync.projectId)) {
        changed = true;
        return { ...sync, laneMapping: exactMapping(source.lanes) };
      }
      const entries = Object.entries(sync.laneMapping).filter(([from, to]) =>
        source.lanes.some(lane => lane.value === from) && lanes.some(lane => lane.value === to));
      if (entries.length === Object.keys(sync.laneMapping).length) return sync;
      changed = true;
      return { ...sync, laneMapping: Object.fromEntries(entries) };
    });
    if (changed) onChange(next);
  }, [ready, loaded, value, lanes, onChange]);
  const mirrored = mirroredLanes(value);
  const projectName = (projectId: string) => projects.find(project => project.id === projectId)?.name ?? "Unavailable source";
  const sourceLaneName = (projectId: string, lane: string) => (ready ? loaded.sources[projectId]?.lanes.find(item => item.value === lane)?.label : undefined) ?? lane;
  const mappedLanes = new Set(syncs.flatMap(sync => Object.values(sync.laneMapping)));
  const unmirrored = lanes.filter(lane => mappedLanes.has(lane.value) && !mirrored.has(lane.value)).map(lane => lane.label);
  const valid = !syncs.length || ready && Object.values(loaded.sources).every(source => !source.error);
  useEffect(() => { onValidityChange(valid); }, [valid, onValidityChange]);
  const available = projects.filter(project => !syncs.some(sync => sync.projectId === project.id));
  const updateMapping = (projectId: string, laneMapping: Record<string, string>) =>
    onChange(mapBoardProjectSyncs(value, sync => sync.projectId === projectId ? { ...sync, laneMapping } : sync));
  return <section className="board-automation project-sync-editor" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`} className="field-label">One-way project sync</h3>
    <p className="settings-help muted">Combine cards from multiple project boards, with separate lane mappings for each source. Sync never writes to source projects or runs lane triggers. Manually added cards are preserved. The order of cards within each lane is this board’s own: reorder synced cards freely, and newly synced cards join the end of their lane. Filters only change which cards are shown.</p>
    <p className="settings-help muted"><strong>Lanes mapped 1:1 mirror the project boards.</strong> When this board’s lane receives exactly one lane from each project mapped into it, adding or moving a card there also moves the issue to that lane on its own project board, so the move survives the next sync. This uses the mover’s issue-editing access and includes manually added cards of those projects; when it isn’t possible, the card keeps its project placement. Mirrored lanes can’t also have “Move on project boards” actions: mapping a lane removes them, and Move related issues only moves on this board there.</p>
    <label>Add source project<select aria-label="Add source project" value="" disabled={!available.length || syncs.length >= MAX_BOARD_SYNC_PROJECTS} onChange={event => {
      const projectId = event.target.value;
      if (!projectId || syncs.some(sync => sync.projectId === projectId)) return;
      autoMatchProjects.current.add(projectId);
      onChange([...syncs, { projectId, laneMapping: {} }]);
    }}>
      <option value="">{syncs.length >= MAX_BOARD_SYNC_PROJECTS ? `Maximum ${MAX_BOARD_SYNC_PROJECTS} projects` : available.length ? "Choose a project to add…" : "No more available projects"}</option>
      {available.map(project => <option key={project.id} value={project.id}>{project.name}{project.archivedAt ? " (archived)" : ""}</option>)}
    </select></label>
    {!syncs.length && <p className="settings-help muted">No project sync configured. Add one or more source projects to get started.</p>}
    {syncs.length > 0 && <div className="project-sync-heading">
      <strong>{syncs.length} source project{syncs.length === 1 ? "" : "s"}</strong>
      <Button type="button" variant="secondary" onClick={() => { autoMatchProjects.current.clear(); onChange(null); }}>Disable all sync</Button>
    </div>}
    {mirrored.size > 0 && <section className="project-sync-mirrors" aria-label="Mirrored lanes">
      <p className="settings-help"><Link2 size={14} aria-hidden="true" /> <strong>Mirrored lanes</strong>: moves here also move issues on their project boards.</p>
      <ul>{lanes.filter(lane => mirrored.has(lane.value)).map(lane => <li key={lane.value} className="settings-help muted">
        <strong>{lane.label}</strong> ↔ {[...mirrored.get(lane.value)!].map(([projectId, sourceLane]) => `${projectName(projectId)}: ${sourceLaneName(projectId, sourceLane)}`).join(" · ")}
      </li>)}</ul>
    </section>}
    {unmirrored.length > 0 && <p role="status" className="settings-help muted">Several lanes of one project map to {unmirrored.join(", ")}, so {unmirrored.length === 1 ? "it doesn’t" : "they don’t"} mirror project boards: moving cards there leaves their project placement to lane triggers, and synced cards return to their project lane on the next sync.</p>}
    {syncs.map((sync, index) => {
      const project = projects.find(item => item.id === sync.projectId);
      const name = project?.name ?? `Unavailable source ${index + 1}`;
      const source = ready ? loaded.sources[sync.projectId] : undefined;
      const sourceLanes = source?.lanes ?? [];
      return <section className="project-sync-source" aria-label={`Sync from ${name}`} key={sync.projectId}>
        <div className="project-sync-heading"><h4>{name}</h4>
          <Button type="button" variant="secondary" aria-label={`Remove sync from ${name}`} onClick={() => {
            autoMatchProjects.current.delete(sync.projectId);
            const next = syncs.filter(item => item.projectId !== sync.projectId);
            onChange(next.length ? next : null);
          }}><Trash2 size={14} /> Remove</Button>
        </div>
        <p className="settings-help muted">Direction: <strong>{name} → this saved board</strong>{Object.values(sync.laneMapping).some(lane => mirrored.has(lane)) ? `; moving cards into mirrored lanes also moves ${name} issues on its project board` : ""}. Exact labels are matched for new sources. Saved lane values survive renames; unmatched lanes remain unsynced.</p>
        {!project && <p role="status" className="settings-help muted">This project is unavailable. Its existing sync settings are preserved; you can remove it or keep it while editing other sources. Only issues you can read are shown.</p>}
        {project?.archivedAt && <p className="settings-help muted">This source is archived. Its cards are still pulled, but moves on this board can’t change its archived project board.</p>}
        {project && !ready && <p role="status">Loading source project lanes…</p>}
        <ErrorNotice error={source?.error ?? ""} />
        {source?.error && <Button type="button" variant="secondary" onClick={() => setRetry(count => count + 1)}>Retry source lanes</Button>}
        {sourceLanes.length > 0 && <Button type="button" variant="secondary" onClick={() => updateMapping(sync.projectId, exactMapping(sourceLanes))}>Match exact lane labels</Button>}
        {sourceLanes.map(sourceLane => {
          const matches = lanes.filter(lane => lane.label === sourceLane.label);
          const duplicateSource = sourceLanes.filter(lane => lane.label === sourceLane.label).length > 1;
          const sourceLabel = duplicateSource ? `${sourceLane.label} (${sourceLane.value})` : sourceLane.label;
          const explicit = sync.laneMapping[sourceLane.value];
          const destination = explicit && lanes.some(lane => lane.value === explicit) ? explicit : "";
          return <label className="project-sync-mapping" key={sourceLane.value}>
            <span>{sourceLabel} →</span>
            <select aria-label={`Destination for ${sourceLabel} from ${name}`} value={destination} onChange={event => {
              const laneMapping = { ...sync.laneMapping };
              if (event.target.value) laneMapping[sourceLane.value] = event.target.value;
              else delete laneMapping[sourceLane.value];
              updateMapping(sync.projectId, laneMapping);
            }}>
              <option value="">Do not sync{matches.length > 1 || duplicateSource ? " (ambiguous labels — choose explicitly)" : ""}</option>
              {lanes.map(lane => <option key={lane.value} value={lane.value}>{lane.label}{lanes.filter(item => item.label === lane.label).length > 1 ? ` (${lane.value})` : ""}</option>)}
            </select>
          </label>;
        })}
        {sourceLanes.length > 0 && <p className="settings-help muted">{Object.keys(sync.laneMapping).length} of {sourceLanes.length} source lanes mapped. Unmapped lanes do not contribute cards.</p>}
      </section>;
    })}
  </section>;
}
