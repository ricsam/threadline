import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { DismissableLayerBranch } from "@radix-ui/react-dismissable-layer";
import { isIssueId, issueReference } from "../../shared/issue-references";
import { useWorkspace } from "../lib/workspace";
import "./issue-hover-card.css";

const IssueHoverCardContent = lazy(() => import("./issue-hover-card-content").then(module => ({ default: module.IssueHoverCardContent })));

/** The pointer must rest on a link this long before its preview opens. */
const OPEN_DELAY = 600;
/** Grace period for moving between the link and its preview. */
const CLOSE_DELAY = 250;
const GAP = 8;
const MARGIN = 12;
const MAX_HEIGHT = 560;
const MIN_HEIGHT = 160;
/** Open below the link unless less than this fits there and more fits above. */
const PREFERRED_SPACE = 300;
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

type Point = { x: number; y: number };
type HoverTarget = { element: HTMLElement; number: string };
type OpenCard = HoverTarget & { point: Point | null; key: number };
type Placement = { side: "top" | "bottom"; left: number; top?: number; bottom?: number; maxHeight: number };

/** Links to this workspace's issues: rendered `!number` references, relationship rows and other
 * same-origin issue URLs, plus editable `!number` chips. Collections opt their own cards and rows
 * out with data-issue-hover-card="off", because clicking those already opens the issue beside them. */
function issueHoverTarget(node: EventTarget | null, workspaceSlug: string): HoverTarget | null {
  if (!(node instanceof Element)) return null;
  const element = node.closest<HTMLElement>("a[href], [data-issue-reference-id]");
  if (!element || element.closest('[data-issue-hover-card="off"], [data-issue-hover-card-root], [inert]')) return null;
  if (element instanceof HTMLAnchorElement) {
    if (element.hasAttribute("download")) return null;
    let url: URL;
    try { url = new URL(element.href, window.location.href); } catch { return null; }
    if (url.origin !== window.location.origin || url.username || url.password) return null;
    const reference = issueReference(url.pathname.replace(/\/$/, ""));
    return reference?.workspaceSlug === workspaceSlug ? { element, number: reference.number } : null;
  }
  const number = element.dataset.issueReferenceId;
  return number && isIssueId(number) ? { element, number } : null;
}

/** Rendering can replace the hovered element; find a successor for the same issue under the pointer. */
function elementAt(point: Point | null, workspaceSlug: string | undefined, number: string) {
  if (!point || !workspaceSlug) return null;
  const target = issueHoverTarget(document.elementFromPoint(point.x, point.y), workspaceSlug);
  return target?.number === number ? target : null;
}

/** Below or above the hovered line of the link, inside the viewport. Null once the link is out of view. */
function placeCard(anchor: HTMLElement, card: HTMLElement, point: Point | null, side: Placement["side"] | null): Placement | null {
  const rects = [...anchor.getClientRects()].filter(rect => rect.width > 0 || rect.height > 0);
  if (!rects.length) return null;
  // A wrapped link has a box per line; anchor to the line that was hovered.
  const rect = (point && rects.find(item => point.x >= item.left - 2 && point.x <= item.right + 2 && point.y >= item.top - 2 && point.y <= item.bottom + 2))
    || anchor.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  if (rect.bottom <= 0 || rect.top >= height || rect.right <= 0 || rect.left >= width) return null;
  const below = height - rect.bottom - GAP - MARGIN;
  const above = rect.top - GAP - MARGIN;
  // Keep the first side while content loads and the page scrolls, so the preview never jumps across the link.
  const chosen = side ?? (below >= PREFERRED_SPACE || below >= above ? "bottom" : "top");
  const maxHeight = Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, chosen === "bottom" ? below : above)));
  const left = Math.round(Math.max(MARGIN, Math.min(rect.left, width - card.offsetWidth - MARGIN)));
  return chosen === "bottom"
    ? { side: chosen, left, top: Math.round(rect.bottom + GAP), maxHeight }
    : { side: chosen, left, bottom: Math.round(height - rect.top + GAP), maxHeight };
}

/** Expanded issue panels and dialogs lock wheel scrolling outside themselves. The preview is a
 * separate portal, so scroll it directly whenever such a lock cancels its wheel events. */
function scrollWithin(root: HTMLElement, event: WheelEvent) {
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? root.clientHeight : 1;
  const x = event.deltaX * unit;
  const y = event.deltaY * unit;
  for (let node: Element | null = event.target as Element; node && root.contains(node); node = node.parentElement) {
    if (!(node instanceof HTMLElement)) continue;
    const style = getComputedStyle(node);
    const canY = y !== 0 && /auto|scroll/.test(style.overflowY) && (y > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0);
    const canX = x !== 0 && /auto|scroll/.test(style.overflowX) && (x > 0 ? node.scrollLeft + node.clientWidth < node.scrollWidth - 1 : node.scrollLeft > 0);
    if (canX || canY) {
      node.scrollBy({ left: canX ? x : 0, top: canY ? y : 0 });
      return;
    }
  }
}

/** One delegated preview for issue links anywhere in the workspace, for mouse and pen hover only.
 * The preview is read-only: it offers links but never issue actions. */
export function IssueHoverCards() {
  const { workspace } = useWorkspace();
  const slug = workspace?.slug;
  const slugRef = useRef(slug);
  slugRef.current = slug;
  const navigate = useNavigate();
  const location = useLocation();
  const [card, setCard] = useState<OpenCard | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const cardElement = useRef<HTMLDivElement>(null);
  const open = useRef<OpenCard | null>(null);
  const pending = useRef<{ target: HoverTarget; timer: number } | null>(null);
  const closeTimer = useRef(0);
  const pointer = useRef<Point | null>(null);
  const pointerInCard = useRef(false);
  const side = useRef<Placement["side"] | null>(null);
  const sequence = useRef(0);

  const cancelPending = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);
  const cancelClose = useCallback(() => window.clearTimeout(closeTimer.current), []);
  const hide = useCallback(() => {
    cancelClose();
    if (!open.current) return;
    open.current = null;
    pointerInCard.current = false;
    setCard(null);
  }, [cancelClose]);
  const dismiss = useCallback(() => {
    cancelPending();
    hide();
  }, [cancelPending, hide]);
  const show = useCallback((target: HoverTarget) => {
    pending.current = null;
    cancelClose();
    if (!target.element.isConnected) return;
    const next = { ...target, point: pointer.current, key: ++sequence.current };
    open.current = next;
    pointerInCard.current = false;
    side.current = null;
    setPlacement(null);
    setCard(next);
  }, [cancelClose]);
  const reposition = useCallback(() => {
    let current = open.current;
    const element = cardElement.current;
    if (!current || !element) return;
    if (!current.element.isConnected) {
      const successor = elementAt(pointer.current, slugRef.current, current.number);
      if (successor) current = open.current = { ...current, element: successor.element };
    }
    const next = current.element.isConnected ? placeCard(current.element, element, current.point, side.current) : null;
    if (!next) {
      // The link scrolled away or was replaced: keep a preview that is being read until the pointer leaves it.
      if (!pointerInCard.current) hide();
      return;
    }
    side.current = next.side;
    setPlacement(previous => previous && previous.left === next.left && previous.top === next.top
      && previous.bottom === next.bottom && previous.maxHeight === next.maxHeight ? previous : next);
  }, [hide]);

  useEffect(() => {
    if (!slug) return;
    let frame = 0;
    const scheduleReposition = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; reposition(); });
    };
    const inCard = (node: EventTarget | null) => node instanceof Node && !!cardElement.current?.contains(node);
    const over = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      if (event.pointerType === "touch") return;
      if (inCard(event.target)) {
        pointerInCard.current = true;
        cancelClose();
        return;
      }
      const target = issueHoverTarget(event.target, slug);
      if (!target) return;
      const current = open.current;
      if (current && (current.element === target.element || !current.element.isConnected && current.number === target.number)) {
        open.current = { ...current, element: target.element };
        cancelClose();
        return;
      }
      // Never open while a button is held, for example while selecting text or dragging.
      if (pending.current?.target.element === target.element || event.buttons) return;
      cancelPending();
      pending.current = {
        target,
        timer: window.setTimeout(() => {
          const ready = target.element.isConnected ? target : elementAt(pointer.current, slug, target.number);
          if (ready) show(ready);
          else pending.current = null;
        }, OPEN_DELAY),
      };
    };
    const scheduleClose = () => {
      cancelClose();
      closeTimer.current = window.setTimeout(hide, CLOSE_DELAY);
    };
    const out = (event: PointerEvent) => {
      const from = event.target as Node;
      const to = event.relatedTarget as Node | null;
      const waiting = pending.current?.target.element;
      if (waiting?.contains(from) && !(to && waiting.contains(to))) cancelPending();
      const current = open.current;
      if (!current) return;
      const within = (node: Node | null) => !!node && (current.element.contains(node) || inCard(node));
      if (inCard(from) && !inCard(to)) pointerInCard.current = false;
      // Selecting text in the preview may drag past its edge; that release decides instead.
      if (within(from) && !within(to) && !event.buttons) scheduleClose();
    };
    const up = (event: PointerEvent) => {
      const current = open.current;
      if (!current || inCard(event.target) || current.element.contains(event.target as Node)) return;
      const selection = window.getSelection();
      // Keep text selected in the preview available for copying.
      if (selection && !selection.isCollapsed && inCard(selection.anchorNode)) return;
      scheduleClose();
    };
    const move = (event: PointerEvent) => { pointer.current = { x: event.clientX, y: event.clientY }; };
    const down = (event: PointerEvent) => { if (!inCard(event.target)) dismiss(); };
    const key = (event: KeyboardEvent) => {
      if (!open.current && !pending.current) return;
      if (event.key === "Escape") {
        // Escape closes only the preview, never an expanded issue or dialog underneath it.
        if (open.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      } else if (MODIFIER_KEYS.has(event.key) || event.ctrlKey || event.metaKey) return;
      dismiss();
    };
    const scroll = (event: Event) => { if (open.current && !inCard(event.target)) scheduleReposition(); };
    const visibility = () => { if (document.visibilityState === "hidden") dismiss(); };
    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerout", out, true);
    document.addEventListener("pointermove", move, { capture: true, passive: true });
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("dragstart", dismiss, true);
    document.addEventListener("scroll", scroll, { capture: true, passive: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", scheduleReposition);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerout", out, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("dragstart", dismiss, true);
      document.removeEventListener("scroll", scroll, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", scheduleReposition);
      window.removeEventListener("blur", dismiss);
      cancelAnimationFrame(frame);
      dismiss();
    };
  }, [slug, show, hide, dismiss, cancelPending, cancelClose, reposition]);

  // A navigation replaces or moves the hovered link.
  useEffect(() => { dismiss(); }, [location.pathname, location.search, location.hash, dismiss]);
  useLayoutEffect(() => { if (card) reposition(); }, [card, reposition]);
  useEffect(() => {
    if (!card) return;
    // Notice links that are replaced or hidden without a scroll or resize.
    const timer = window.setInterval(reposition, 500);
    const wheel = (event: WheelEvent) => {
      const root = cardElement.current;
      if (event.defaultPrevented && !event.ctrlKey && root && event.target instanceof Element && root.contains(event.target)) scrollWithin(root, event);
    };
    window.addEventListener("wheel", wheel, { passive: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("wheel", wheel);
    };
  }, [card, reposition]);

  function openLink(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!link || link.target || link.hasAttribute("download")) return;
    let url: URL;
    try { url = new URL(link.href); } catch { return; }
    if (url.origin !== window.location.origin) return;
    event.preventDefault();
    const source = open.current?.element;
    dismiss();
    // The heading opens the issue exactly as the hovered link does, for example in a collection's panel.
    if (link.hasAttribute("data-issue-hover-card-primary") && source?.isConnected) source.click();
    else navigate(`${url.pathname}${url.search}${url.hash}`);
  }

  if (!card) return null;
  return createPortal(
    <DismissableLayerBranch ref={cardElement} className="issue-hover-card" data-issue-hover-card-root=""
      role="group" aria-label={`Issue !${card.number} preview`}
      style={placement ? { left: placement.left, top: placement.top, bottom: placement.bottom, maxHeight: placement.maxHeight } : { left: 0, top: 0, visibility: "hidden" }}
      onMouseDown={(event) => {
        // Keep focus where it was (often inside a modal that traps it); links still receive their click.
        if (event.button === 0 && (event.target as Element).closest("a[href]")) event.preventDefault();
      }}
      onClick={openLink}>
      <Suspense fallback={<p className="issue-hover-card-status muted" role="status">Loading issue !{card.number}…</p>}>
        <IssueHoverCardContent key={card.key} number={card.number} />
      </Suspense>
    </DismissableLayerBranch>,
    document.body,
  );
}
