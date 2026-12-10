import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LockKeyhole, Settings2, Trash2, Users } from "lucide-react";
import type { ViewSummary } from "../../shared/views";
import { api, message } from "../lib/api";
import { useWorkspace, workspacePath } from "../lib/workspace";
import { ActionMenu, type ActionMenuItem } from "./ui/action-menu";
import { useNotification } from "./ui/snackbar";
import { Button, ErrorNotice, Loading, Modal } from "./ui/primitives";

export function ViewVisibility({ view }: { view: ViewSummary }) {
  return <span className="view-visibility">
    {view.visibility === "private" ? <LockKeyhole size={14} aria-hidden="true" /> : <Users size={14} aria-hidden="true" />}
    {view.visibility === "private" ? "Private · Only you" : "Shared · Workspace"}
    {" · "}{view.access === "write" ? "Can edit view" : "Read-only view"}
  </span>;
}

type Step = "settings" | "delete";
const savedContent: Record<ViewSummary["kind"], string> = {
  board: "its lanes, card placements, lane triggers and project sync settings",
  table: "its saved filters and search",
  canvas: "its root issues, removed cards, card positions and arrow sides",
};
function deleteDescription(view: ViewSummary) {
  const shared = view.visibility === "workspace";
  return `This permanently deletes ${shared ? "this shared" : "your private"} ${view.kind}${shared ? " for everyone who can access it" : ""}, including ${savedContent[view.kind]}. Issues, comments and project boards are not deleted. This cannot be undone.`;
}

/** One ⋮ menu for every view kind and the Views list. Management actions stay
 * listed when unavailable, with the reason, so people can tell why and who can. */
export function ViewActionsMenu({ view, slug, label = "View actions", items = [], lockReason, beforeManage, onChanged, onDeleted, triggerClassName }: {
  view: ViewSummary;
  slug: string;
  label?: string;
  /** Page actions listed before view management. */
  items?: ActionMenuItem[];
  /** Why management must wait, such as unsaved or in-flight changes to this view. */
  lockReason?: string;
  /** Return false to keep the dialog closed, such as for an unsaved issue preview. */
  beforeManage?: () => boolean;
  onChanged: (view: ViewSummary) => void;
  /** Defaults to returning to the Views list. */
  onDeleted?: (view: ViewSummary) => void;
  triggerClassName?: string;
}) {
  const navigate = useNavigate();
  const notify = useNotification();
  const { users } = useWorkspace();
  const trigger = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState<Step | null>(null);
  const owner = users.find(user => user.id === view.ownerId)?.name;
  const unavailable = !view.canManage || !!lockReason;
  const managers = !view.ownerId ? "a workspace administrator" : `${owner ? `its owner, ${owner},` : "its owner"} or a workspace administrator`;
  const note = !view.canManage ? `Only ${managers} can rename, share or delete this view.` : lockReason;
  function open(next: Step) {
    if (!beforeManage || beforeManage()) setStep(next);
  }
  return <>
    <ActionMenu label={label} triggerRef={trigger} triggerClassName={triggerClassName} note={note} items={[
      ...items,
      { id: "view-settings", label: "View settings", icon: <Settings2 size={15} aria-hidden="true" />, separated: items.length > 0, disabled: unavailable, onSelect: () => open("settings") },
      { id: "delete-view", label: "Delete view", icon: <Trash2 size={15} aria-hidden="true" />, disabled: unavailable, onSelect: () => open("delete") },
    ]} />
    {step && <ViewManagementDialog view={view} slug={slug} initialStep={step} locked={!!lockReason}
      onClose={() => setStep(null)}
      // After a rename remounts the page, or a tile leaves the Views list, the trigger is
      // gone; the list then moves focus to a neighbouring tile itself.
      onCloseAutoFocus={event => { event.preventDefault(); if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); }}
      onChanged={next => { setStep(null); notify("View settings saved."); onChanged(next); }}
      onDeleted={deleted => {
        setStep(null);
        notify(`Deleted “${deleted.name}”.`);
        if (onDeleted) onDeleted(deleted);
        else navigate(workspacePath(slug, "/views"));
      }} />}
  </>;
}

/** Metadata mutations use a fresh revision, never the potentially stale layout revision. */
function ViewManagementDialog({ view, slug, initialStep, locked, onClose, onCloseAutoFocus, onChanged, onDeleted }: {
  view: ViewSummary;
  slug: string;
  initialStep: Step;
  locked: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onChanged: (view: ViewSummary) => void;
  onDeleted: (view: ViewSummary) => void;
}) {
  const [step, setStep] = useState(initialStep);
  const [current, setCurrent] = useState<ViewSummary | null>(null);
  const [name, setName] = useState(view.name);
  const [visibility, setVisibility] = useState<ViewSummary["visibility"]>(view.visibility);
  const [canShare, setCanShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    const options = { headers: { "X-Workspace-Slug": slug } };
    void Promise.all([
      api<{ view: ViewSummary }>(`/api/views/${encodeURIComponent(view.id)}`, options),
      api<{ canCreateShared: boolean }>("/api/views", options),
    ]).then(([data, permissions]) => {
      if (!active) return;
      setCurrent(data.view); setName(data.view.name); setVisibility(data.view.visibility);
      setCanShare(permissions.canCreateShared);
    }).catch(cause => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [slug, view.id]);
  async function submit(remove: boolean) {
    if (!current?.canManage || busy || locked || (!remove && !name.trim())) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ view: ViewSummary }>(`/api/views/${encodeURIComponent(view.id)}`, {
        headers: { "X-Workspace-Slug": slug }, method: remove ? "DELETE" : "PATCH",
        body: JSON.stringify(remove ? { revision: current.revision } : {
          revision: current.revision, name: name.trim(), visibility,
        }),
      });
      if (!alive.current) return;
      if (remove) onDeleted(current);
      else onChanged(result.view);
    } catch (cause) {
      if (alive.current) setError(`${message(cause)} Close and reopen this dialog to load the latest saved version before trying again.`);
    } finally { if (alive.current) setBusy(false); }
  }
  const deleting = step === "delete";
  return <Modal open title={deleting ? `Delete “${(current ?? view).name}”?` : "View settings"}
    description={deleting && current?.canManage ? deleteDescription(current) : undefined}
    onOpenChange={next => { if (!next && !busy) onClose(); }} onCloseAutoFocus={onCloseAutoFocus}>
    <ErrorNotice error={error} />
    {!current ? !error && <Loading /> : !current.canManage ? <p>You no longer have permission to manage this view.</p> : deleting ?
      <div className="form-actions">
        {/* The safe choice is focused; deleting takes a deliberate second step. */}
        <Button autoFocus variant="secondary" disabled={busy} onClick={() => initialStep === "delete" ? onClose() : setStep("settings")}>Cancel</Button>
        <Button variant="danger" disabled={busy || locked || !!error} onClick={() => void submit(true)}>{busy ? "Deleting…" : "Delete view"}</Button>
      </div>
    : <form onSubmit={event => { event.preventDefault(); void submit(false); }}>
      <label>View name<input autoFocus maxLength={100} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
      <label>Visibility<select aria-label="Visibility" value={visibility} disabled={busy} onChange={event => setVisibility(event.target.value as ViewSummary["visibility"])}>
        <option value="private">Private — only you</option>
        <option value="workspace" disabled={current.visibility === "private" && !canShare}>Shared — workspace</option>
      </select></label>
      <p className="muted">{visibility === "private" ? "Only the owner can access a private view, including when other members are administrators."
        : "Workspace access settings decide who can see or edit this shared view. Each person still sees only the issues they can access; sharing a view never grants issue access."}</p>
      {visibility === "private" && current.visibility === "workspace" && <p role="note">Making this view private makes you its owner and removes access for everyone else.</p>}
      {current.visibility === "private" && !canShare && <p className="muted">You do not have permission to create shared views.</p>}
      <div className="form-actions">
        <Button type="button" variant="secondary" disabled={busy || locked || !!error} onClick={() => setStep("delete")}>Delete view…</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button disabled={busy || locked || !!error || !name.trim() || (name.trim() === current.name && visibility === current.visibility)}>{busy ? "Saving…" : "Save view"}</Button>
      </div>
    </form>}
  </Modal>;
}
