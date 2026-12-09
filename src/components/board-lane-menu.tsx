import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDownWideNarrow, ArrowLeft, ArrowRight, ChevronsLeftRight, ChevronsRightLeft, EllipsisVertical, EyeOff, Pencil, Trash2 } from "lucide-react";
import type { BoardLane } from "../../shared/types";
import { isLaneName } from "../../shared/lane-names";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import { Tooltip } from "./ui/tooltip";

type MenuEntry = { label: string; icon?: ReactNode; disabled?: boolean; onSelect: () => void } | { help: string } | { separator: true };

/** Native top-layer popovers stay visible outside the scrolling board. */
function LaneMenu({ label, text, icon, className = "", disabled, entries }: {
  label: string; text?: string; icon: ReactNode; className?: string; disabled: boolean; entries: MenuEntry[];
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const items = () => [...(panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
  useEffect(() => {
    if (!open) return;
    const position = () => {
      if (!trigger.current || !panel.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const box = panel.current.getBoundingClientRect();
      panel.current.style.left = `${Math.max(8, Math.min(anchor.right - box.width, window.innerWidth - box.width - 8))}px`;
      panel.current.style.top = `${Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - box.height - 8))}px`;
    };
    position();
    items()[0]?.focus();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);
  useEffect(() => { if (disabled) panel.current?.hidePopover(); }, [disabled]);
  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = items();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % buttons.length; break;
      case "ArrowUp": next = (index - 1 + buttons.length) % buttons.length; break;
      case "Home": next = 0; break;
      case "End": next = buttons.length - 1; break;
      case "Escape": event.preventDefault(); close(); return;
      case "Tab": close(); return;
      default: return;
    }
    event.preventDefault();
    buttons[next]?.focus();
  }
  return <>
    <Tooltip content={label}><button ref={trigger} type="button"
      className={`${text ? "btn btn-secondary" : "icon-button"} ${className}`}
      popoverTarget={id} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id}
      disabled={disabled} onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); panel.current?.showPopover();
        }
      }}>{icon}{text}</button></Tooltip>
    <div ref={panel} id={id} popover="auto" role="menu" aria-label={label} className="board-actions-menu"
      onToggle={(event) => setOpen(event.newState === "open")} onKeyDown={keyDown}>
      {entries.map((entry, index) => "help" in entry ? <span key={index} className="board-menu-help">{entry.help}</span>
        : "separator" in entry ? <div key={index} role="separator" />
        : <button key={entry.label} type="button" role="menuitem" tabIndex={-1} aria-disabled={entry.disabled || disabled || undefined}
          onClick={() => { if (entry.disabled || disabled) return; close(); entry.onSelect(); }}>
          {entry.icon}<span>{entry.label}</span>
        </button>)}
    </div>
  </>;
}

export function BoardLaneMenu({ lane, collapsed, disabled, readOnly, layoutReadOnly = false, canRemove, canMoveLeft, canMoveRight, onCollapse, onHide, onRename, onRemove, onMove, onSortByRank, sortBlocker, privateBoard = false, workspaceBoard = false }: {
  lane: BoardLane; collapsed: boolean; disabled: boolean; readOnly: boolean; layoutReadOnly?: boolean; canRemove: boolean; canMoveLeft: boolean; canMoveRight: boolean; privateBoard?: boolean; workspaceBoard?: boolean;
  onCollapse: () => void; onHide: () => void; onRename: () => void; onRemove: () => void; onMove: (direction: "left" | "right") => void;
  /** Orders the lane's cards by rank, highest first. */
  onSortByRank?: () => void;
  /** Why this lane cannot be sorted now, shown instead of the sort help. */
  sortBlocker?: string;
}) {
  const sortEntries: MenuEntry[] = onSortByRank ? [
    { label: "Sort by rank", icon: <ArrowDownWideNarrow size={15} />, disabled: !!sortBlocker, onSelect: onSortByRank },
    { help: sortBlocker ?? `Highest rank first. ${workspaceBoard ? "Changes the order for everyone using this board." : privateBoard ? "Changes only your board." : "Changes the order for your team."}` },
    { separator: true },
  ] : [];
  return <LaneMenu label={`${lane.label} lane actions`} icon={<EllipsisVertical size={16} />} className="board-lane-menu-trigger" disabled={disabled} entries={[
    { label: collapsed ? "Expand" : "Collapse", icon: collapsed ? <ChevronsLeftRight size={15} /> : <ChevronsRightLeft size={15} />, disabled: layoutReadOnly, onSelect: onCollapse },
    { label: "Hide", icon: <EyeOff size={15} />, disabled: layoutReadOnly, onSelect: onHide },
    { help: workspaceBoard ? "Collapse and hide apply to everyone in this workspace board." : "Collapse and hide apply only to your view." },
    { separator: true },
    ...sortEntries,
    { label: "Rename", icon: <Pencil size={15} />, disabled: readOnly, onSelect: onRename },
    { label: "Delete", icon: <Trash2 size={15} />, disabled: readOnly || !canRemove, onSelect: onRemove },
    { label: "Move to left", icon: <ArrowLeft size={15} />, disabled: readOnly || !canMoveLeft, onSelect: () => onMove("left") },
    { label: "Move to right", icon: <ArrowRight size={15} />, disabled: readOnly || !canMoveRight, onSelect: () => onMove("right") },
    { help: workspaceBoard ? "Members with view write access can change these lanes. Project boards and issues are not changed." : privateBoard ? "Lane changes are private. Project boards and issues are not changed." : readOnly ? "Only the project's owner and editors can manage lanes on an active board." : "Rename, delete and reorder are shared with your team. Deleting a lane keeps its issues." },
  ]} />;
}

export function BoardLaneDialog({ lane, kind, onSave, onClose, onClosed, privateBoard = false, workspaceBoard = false, disabled = false, staged = false }: {
  lane: BoardLane; kind: "rename" | "remove"; onSave: (label?: string) => Promise<void>; onClose: () => void; onClosed: () => void; privateBoard?: boolean; workspaceBoard?: boolean; disabled?: boolean; staged?: boolean;
}) {
  const id = useId();
  const [name, setName] = useState(lane.label);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rename = kind === "rename";
  const scope = workspaceBoard ? "Changes apply to everyone in this workspace board. Project boards are not changed."
    : privateBoard ? "Changes are private to your board. Project boards are not changed." : "Changes are shared with your team.";
  const effect = rename ? "Issues stay in the same lane."
    : "This deletes the lane, not its issues. Its issues move to the first remaining lane. Use Hide instead to change only visibility. Deleted custom lanes cannot be restored; default lanes can be added again with their original names, without restoring their former cards.";
  return <Modal open title={rename ? "Rename lane" : `Delete ${lane.label} lane?`}
    description={`${scope} ${effect}${staged ? " Changes take effect only after Save board; Cancel in Manage lanes discards them." : ""}`}
    onOpenChange={(open) => { if (!open && !busy) onClose(); }}
    onCloseAutoFocus={(event) => { event.preventDefault(); onClosed(); }}>
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || disabled || rename && !isLaneName(name)) return;
      setBusy(true); setError("");
      try { await onSave(rename ? name.trim() : undefined); onClose(); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update lane"); }
      finally { setBusy(false); }
    }}>
      {rename && <><label htmlFor={id}>Lane name<input id={id} value={name} maxLength={60} pattern="[a-z][a-z0-9]*(-[a-z0-9]+)*" autoCapitalize="none" spellCheck={false} required disabled={busy || disabled} aria-invalid={!isLaneName(name) || undefined} aria-describedby={`${id}-help`} onChange={(event) => setName(event.target.value)} /></label>
        <p id={`${id}-help`} className="settings-help muted">Start with a lowercase letter; use lowercase letters, numbers, and single dashes, like in-review (up to 60 characters).</p></>}
      <ErrorNotice error={error} />
      <div className="form-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant={rename || staged ? "primary" : "danger"} disabled={busy || disabled || rename && !isLaneName(name)}>{busy ? "Saving…" : rename ? staged ? "Apply name" : "Save name" : "Delete lane"}</Button>
      </div>
    </form>
  </Modal>;
}
