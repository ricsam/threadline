import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router-dom";

/** Scroll offsets of the window and of the element and each ancestor that can
 * scroll, as [depth from the element, left, top]. Depth identifies the same
 * container again after the page remounts. */
interface ScrollSnapshot {
  window: [number, number];
  elements: [number, number, number][];
}

const STORAGE_KEY = "threadline:scroll-memory";
const LIMIT = 50;
/** Give slow-loading content this long to grow tall enough before giving up. */
const RESTORE_TIMEOUT = 3000;
// Any of these means the user took over scrolling; never fight them.
const USER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

let memory: Map<string, ScrollSnapshot> | null = null;

/**
 * Gives the document's first history entry its own key. React Router calls an
 * entry without one "default", so every page opened by URL in this tab would
 * share its remembered position. The key lives in history.state, which survives
 * reloads and Back/Forward, like the keys of in-app navigations. Call it before
 * creating the router.
 */
export function ensureHistoryEntryKey() {
  const state = window.history.state as { key?: unknown } | null;
  if (state?.key) return;
  try { window.history.replaceState({ ...state, key: Math.random().toString(36).slice(2, 10) }, ""); }
  catch { /* Without a key the entry falls back to React Router's default. */ }
}
function snapshots() {
  if (!memory) {
    try { memory = new Map(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]")); }
    catch { memory = new Map(); }
  }
  return memory;
}
function remember(entry: string, snapshot: ScrollSnapshot) {
  const map = snapshots();
  map.delete(entry);
  map.set(entry, snapshot);
  while (map.size > LIMIT) map.delete(map.keys().next().value!);
  // Session storage keeps positions across a reload or a mobile browser
  // discarding the tab; history entries keep their keys across both.
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...map])); } catch { /* Memory still works. */ }
}

function scrollable(element: Element) {
  const style = getComputedStyle(element);
  return /auto|scroll|overlay/.test(style.overflowX + style.overflowY);
}
/** The element and its ancestors below <body>, which the window scroll covers. */
function chain(element: HTMLElement) {
  const elements: HTMLElement[] = [];
  for (let node: HTMLElement | null = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    elements.push(node);
  }
  return elements;
}
function capture(element: HTMLElement): ScrollSnapshot {
  return {
    window: [Math.round(window.scrollX), Math.round(window.scrollY)],
    elements: chain(element).flatMap((node, depth) => scrollable(node) && (node.scrollLeft || node.scrollTop)
      ? [[depth, Math.round(node.scrollLeft), Math.round(node.scrollTop)] as [number, number, number]] : []),
  };
}
/** Applies a snapshot; true once every offset is reached. Content that is still
 * loading may be too short, so callers retry as it grows. */
function apply(element: HTMLElement, snapshot: ScrollSnapshot) {
  const nodes = chain(element);
  let reached = true;
  for (const [depth, left, top] of snapshot.elements) {
    const node = nodes[depth];
    if (!node || !scrollable(node)) continue;
    if (Math.abs(node.scrollLeft - left) > 1 || Math.abs(node.scrollTop - top) > 1) node.scrollTo({ left, top, behavior: "instant" });
    reached &&= Math.abs(node.scrollLeft - left) <= 1 && Math.abs(node.scrollTop - top) <= 1;
  }
  const [x, y] = snapshot.window;
  if (Math.abs(window.scrollX - x) > 1 || Math.abs(window.scrollY - y) > 1) window.scrollTo({ left: x, top: y, behavior: "instant" });
  return reached && Math.abs(window.scrollX - x) <= 1 && Math.abs(window.scrollY - y) <= 1;
}

/**
 * Remembers where a collection was scrolled, per history entry, and restores it
 * when the collection mounts again for that entry, such as after opening an
 * issue page and going Back. It covers the window and every scrolling
 * container from `ref` up, so mobile (window and horizontal board scroll) and
 * desktop (the collection pane) layouts both return to where the user was.
 * A new navigation has a new history entry and starts where the page puts it.
 */
export function useScrollMemory(ref: RefObject<HTMLElement | null>, scope: string) {
  const { key } = useLocation();
  const entry = `${scope}:${key}`;
  const restoring = useRef(false);
  const mountedEntry = useRef(entry);
  useLayoutEffect(() => {
    const element = ref.current;
    const saved = snapshots().get(mountedEntry.current);
    if (!element || !saved) return;
    restoring.current = true;
    let frame = 0;
    const finish = () => {
      restoring.current = false;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      observer.disconnect();
      for (const type of USER_INPUT) window.removeEventListener(type, finish, true);
    };
    const attempt = () => { if (apply(element, saved)) finish(); };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(attempt);
    });
    const timeout = setTimeout(finish, RESTORE_TIMEOUT);
    for (const type of USER_INPUT) window.addEventListener(type, finish, { capture: true, passive: true });
    observer.observe(element);
    observer.observe(document.body);
    attempt();
    return finish;
  }, [ref]);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // A same-page entry (an issue preview's #issue-N) starts where its
    // predecessor was, so Back to it later returns there too.
    if (!restoring.current) remember(entry, capture(element));
    let frame = 0;
    const record = (event: Event) => {
      if (restoring.current || !element.isConnected) return;
      // Only the window and containers around this collection, not menus or the issue sidebar.
      if (event.target !== document && !(event.target instanceof Node && event.target.contains(element))) return;
      cancelAnimationFrame(frame);
      // A page replacing this one shortens the document; never record that.
      frame = requestAnimationFrame(() => { if (!restoring.current && element.isConnected) remember(entry, capture(element)); });
    };
    window.addEventListener("scroll", record, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", record, true);
    };
  }, [entry, ref]);
}
