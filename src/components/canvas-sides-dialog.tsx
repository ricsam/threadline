import { useId, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, type LucideIcon } from "lucide-react";
import { CANVAS_SIDES, sameCanvasCardSides, type CanvasCardSides, type CanvasSide, type CanvasSideChanges, type CanvasSideRole } from "../../shared/canvas-sides";
import { Button, Modal } from "./ui/primitives";
import "./canvas-sides-dialog.css";

type Choice = CanvasSideRole | "none" | "keep";
const sideNames: Record<CanvasSide, string> = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" };
// Arrows point from an issue to its prerequisites: out of "Depends on" sides, into "Blocks" sides.
const outward: Record<CanvasSide, LucideIcon> = { top: ArrowUp, right: ArrowRight, bottom: ArrowDown, left: ArrowLeft };
const inward: Record<CanvasSide, LucideIcon> = { top: ArrowDown, right: ArrowLeft, bottom: ArrowUp, left: ArrowRight };
const presets: { label: string; icon: LucideIcon; sides: CanvasCardSides }[] = [
  { label: "Right (default)", icon: ArrowRight, sides: { left: "dependents", right: "dependencies" } },
  { label: "Down", icon: ArrowDown, sides: { top: "dependents", bottom: "dependencies" } },
  { label: "Left", icon: ArrowLeft, sides: { right: "dependents", left: "dependencies" } },
  { label: "Up", icon: ArrowUp, sides: { bottom: "dependents", top: "dependencies" } },
];
const choicesOf = (sides: CanvasCardSides) => Object.fromEntries(CANVAS_SIDES.map(side => [side, sides[side] ?? "none"])) as Record<CanvasSide, Choice>;

/** Choose, for each side of one or more canvas cards, whether arrows to their
 * prerequisites start there ("Depends on"), arrows from the issues they block end
 * there ("Blocks"), or nothing attaches. Sides where the cards differ start as
 * "Keep current", so editing one side never overwrites the others. */
export function CanvasSidesDialog({ subject, cards, disabled = false, onApply, onClose }: {
  /** Names what is edited, such as "!12" or "3 cards". */
  subject: string;
  /** The current sides of every card being edited. */
  cards: readonly CanvasCardSides[];
  disabled?: boolean;
  onApply: (changes: CanvasSideChanges) => void;
  onClose: () => void;
}) {
  const [initial] = useState(() => Object.fromEntries(CANVAS_SIDES.map(side => {
    const choices = new Set(cards.map(card => card[side] ?? "none"));
    return [side, choices.size === 1 ? [...choices][0]! : "keep"];
  })) as Record<CanvasSide, Choice>);
  const [choices, setChoices] = useState(initial);
  // The Modal has no Radix trigger to return to, so remember what opened it.
  const [opener] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const presetLabel = useId();
  const firstField = useRef<HTMLSelectElement>(null);
  const unchanged = CANVAS_SIDES.every(side => choices[side] === initial[side]);
  const current: CanvasCardSides = Object.fromEntries(CANVAS_SIDES.flatMap(side => choices[side] === "none" || choices[side] === "keep" ? [] : [[side, choices[side]]]));
  const mixed = CANVAS_SIDES.some(side => choices[side] === "keep");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || unchanged) return;
    onApply(Object.fromEntries(CANVAS_SIDES.flatMap(side => choices[side] === "keep" ? [] : [[side, choices[side]]])) as CanvasSideChanges);
  }
  return <Modal open title={`Arrow sides for ${subject}`} className="canvas-sides-dialog"
    description={`Choose where dependency arrows attach to ${cards.length > 1 ? `the ${subject}` : subject} on this canvas.`}
    onOpenChange={open => { if (!open) onClose(); }}
    // Start on the first side; `autoFocus` would make Radix treat it as the opener.
    onOpenAutoFocus={event => { event.preventDefault(); firstField.current?.focus(); }}
    onCloseAutoFocus={event => { event.preventDefault(); if (opener?.isConnected) opener.focus({ preventScroll: true }); }}>
    <form onSubmit={submit}>
      <div className="canvas-sides-presets" role="group" aria-labelledby={presetLabel}>
        <span id={presetLabel} className="field-label">Arrows point</span>
        <div>{presets.map(preset => {
          const Icon = preset.icon;
          return <Button key={preset.label} type="button" variant="secondary" disabled={disabled} aria-pressed={!mixed && sameCanvasCardSides(current, preset.sides)}
            onClick={() => setChoices(choicesOf(preset.sides))}><Icon size={15} aria-hidden="true" />{preset.label}</Button>;
        })}</div>
      </div>
      <div className="canvas-sides-editor">
        {CANVAS_SIDES.map(side => <label key={side} className={`canvas-sides-field is-${side}`}>{sideNames[side]}
          <select ref={side === "top" ? firstField : undefined} aria-label={`${sideNames[side]} side`} value={choices[side]} disabled={disabled}
            onChange={event => { const value = event.target.value as Choice; setChoices(previous => ({ ...previous, [side]: value })); }}>
            <option value="dependencies">Depends on</option>
            <option value="dependents">Blocks</option>
            <option value="none">None</option>
            {initial[side] === "keep" && <option value="keep">Keep current</option>}
          </select>
        </label>)}
        <div className="canvas-sides-preview" aria-hidden="true">
          <span>{subject}</span>
          {CANVAS_SIDES.map(side => {
            const choice = choices[side];
            if (choice === "none") return null;
            const Icon = choice === "dependencies" ? outward[side] : choice === "dependents" ? inward[side] : null;
            return <span key={side} className={`canvas-sides-marker is-${side} is-${choice}`}>{Icon ? <Icon size={13} strokeWidth={2.5} /> : "?"}</span>;
          })}
        </div>
      </div>
      <dl className="canvas-sides-legend">
        <div><dt>Depends on</dt><dd>Arrows to the issues it depends on start here. Drag from this side's dot onto another card to add a dependency.</dd></div>
        <div><dt>Blocks</dt><dd>Arrows from issues that depend on it end here. Dropping an arrow on the card connects it at the closest Blocks side.</dd></div>
        <div><dt>None</dt><dd>No arrows attach here.</dd></div>
      </dl>
      {CANVAS_SIDES.some(side => initial[side] === "keep") && <p className="muted canvas-sides-note">These cards differ on some sides. Keep current leaves each card's own choice for that side.</p>}
      <p className="muted canvas-sides-note">When several sides share a kind, each arrow uses the side closest to the other card. Without a Depends on or Blocks side, a card still shows those arrows at its closest side, but you cannot drag from it or drop onto it. Auto-organize and new cards follow the way most cards' arrows point. Arrow sides belong to this canvas: Save canvas to keep them.</p>
      <div className="form-actions">
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={disabled || unchanged}>Apply</Button>
      </div>
    </form>
  </Modal>;
}
