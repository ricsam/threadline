import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Tooltip } from "./ui/tooltip";
import { Check, ChevronDown, CircleCheck, Columns3, EllipsisVertical, RotateCcw, X } from "lucide-react";
import type { BoardLane, Lane } from "../../shared/types";
import type { BoardOrderAction } from "../lib/board-order";

export interface BoardReorderControls {
  onReorder?: (action: BoardOrderAction) => void;
  reorderAvailable?: Partial<Record<BoardOrderAction, boolean>>;
  orderContext?: "lane" | "group";
}

/** A top-layer menu, so the horizontally scrolling board never clips it. */
export function BoardActionsMenu({ label, text, buttonVariant = "secondary", count = 1, lanes, currentLane, disabled, onMove, onRemove, onReorder, reorderAvailable, orderContext = "lane", getReorder, issueState, issueStateDisabled, onChangeIssueState, pluginActions }: {
  label: string;
  text?: string;
  buttonVariant?: "secondary" | "ghost";
  count?: number;
  lanes: BoardLane[];
  currentLane?: Lane;
  disabled: boolean;
  onMove: (lane: Lane) => void;
  onRemove?: () => void;
  onReorder?: (action: BoardOrderAction) => void;
  reorderAvailable?: Partial<Record<BoardOrderAction, boolean>>;
  orderContext?: "lane" | "group";
  /** Compute reorder availability lazily only while the menu is open. */
  getReorder?: () => BoardReorderControls;
  /** Lifecycle actions always target this card, never the board selection. */
  issueState?: "open" | "closed";
  issueStateDisabled?: boolean;
  onChangeIssueState?: () => void;
  /** Plugin actions, such as Implement with Octomerge, rendered as this menu's items. Like
   * the lifecycle action they target only this card, and stay available when
   * board changes are not. */
  pluginActions?: (menu: { open: boolean; close: () => void }) => ReactNode;
}) {
  const id = useId();
  const triggerDisabled = disabled && (!onChangeIssueState || !!issueStateDisabled) && !pluginActions;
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
      const below = anchor.bottom + 6;
      panel.current.style.top = `${below + box.height > window.innerHeight - 8 ? Math.max(8, anchor.top - box.height - 6) : below}px`;
    };
    position();
    items()[0]?.focus();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    // Plugin items can add an explanation after opening; keep the menu on screen.
    const resized = new ResizeObserver(position);
    if (panel.current) resized.observe(panel.current);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      resized.disconnect();
    };
  }, [open]);
  useEffect(() => { if (triggerDisabled) panel.current?.hidePopover(); }, [triggerDisabled]);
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
  const reorder = open ? (getReorder ? getReorder() : { onReorder, reorderAvailable, orderContext }) : null;
  const resolvedOrderContext = reorder?.orderContext ?? "lane";
  return <>
    <Tooltip content={label}><button ref={trigger} type="button" className={text ? `btn btn-${buttonVariant} dock-action-btn` : "icon-button"}
      popoverTarget={id} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id}
      disabled={triggerDisabled} onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); panel.current?.showPopover();
        }
      }}>
      {text ? <><Columns3 size={14} strokeWidth={1.8} aria-hidden="true" /><span>{text}</span><ChevronDown size={13} strokeWidth={1.85} aria-hidden="true" /></> : <EllipsisVertical size={16} />}
    </button></Tooltip>
    <div ref={panel} id={id} popover="auto" role="menu" aria-label={label} className="board-actions-menu"
      onToggle={(event) => setOpen(event.newState === "open")} onKeyDown={keyDown}>
      {open && <>
        {onChangeIssueState && <>
          <button type="button" role="menuitem" tabIndex={-1} aria-disabled={issueStateDisabled}
            onClick={() => { if (issueStateDisabled) return; close(); onChangeIssueState(); }}>
            {issueState === "closed" ? <RotateCcw size={14} /> : <CircleCheck size={14} />}
            <span>{issueState === "closed" ? "Reopen issue" : "Close issue"}</span>
          </button>
          <span className="board-menu-help">{issueState === "closed" ? "Reopens only this issue." : "Closes only this issue as completed."}</span>
          <div role="separator" />
        </>}
        {pluginActions && <>
          {pluginActions({ open, close })}
          <div role="separator" />
        </>}
        {count > 1 && <span className="board-menu-help">Board changes apply to {count} selected issues</span>}
        <span className="board-menu-heading">Move to lane</span>
        {lanes.map((lane) => <button key={lane.value} type="button" role="menuitem" tabIndex={-1}
          aria-disabled={disabled || lane.value === currentLane} onClick={() => {
            if (disabled || lane.value === currentLane) return;
            close(); onMove(lane.value);
          }}>
          <span>{lane.label}</span>{lane.value === currentLane && <><Check size={14} /><span className="sr-only"> (current lane)</span></>}
        </button>)}
        {reorder?.onReorder && <>
          <div role="separator" />
          <span className="board-menu-heading">Order in {resolvedOrderContext}</span>
          {resolvedOrderContext === "group" && <span className="board-menu-help">Reorders this frame’s visible members. Requires permission to arrange every member; use Group actions to move the frame.</span>}
          {([ ["up", "Move up"], ["down", "Move down"], ["top", "Move to top"], ["bottom", "Move to bottom"] ] as const).map(([action, name]) =>
            <button key={action} type="button" role="menuitem" tabIndex={-1} aria-disabled={disabled || !reorder.reorderAvailable?.[action]}
              onClick={() => { if (disabled || !reorder.reorderAvailable?.[action]) return; close(); reorder.onReorder!(action); }}>{name}</button>,
          )}
          {!currentLane && count > 1 && <span className="board-menu-help">Select issues in one lane to reorder with these controls.</span>}
        </>}
        {onRemove && <>
        <div role="separator" />
        <button type="button" role="menuitem" tabIndex={-1} aria-disabled={disabled} onClick={() => {
          if (disabled) return;
          close(); onRemove();
        }}><X size={14} /><span>Remove from board</span></button>
        <span className="board-menu-help">Removing keeps the issue in the list.</span>
        </>}
      </>}
    </div>
  </>;
}
