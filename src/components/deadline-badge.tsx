import { useMemo, useSyncExternalStore } from "react";
import { formatDeadlineDateTime, formatDeadlineTime } from "../lib/deadline-time";
import { Tooltip } from "./ui/tooltip";
import "./deadline-badge.css";

// One clock for all mounted badges. Stop it when the last subscriber leaves and
// refresh immediately on returning to a suspended/background browser tab.
let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
function tick() { now = Date.now(); listeners.forEach(listener => listener()); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    tick();
    timer = setInterval(tick, 1000);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", tick);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", tick);
    }
  };
}
const snapshot = () => now;

export function DeadlineBadge({ at, mode = "left", className = "" }: { at: string; mode?: "left" | "relative"; className?: string }) {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  const exact = useMemo(() => formatDeadlineDateTime(at), [at]);
  if (!Number.isFinite(Date.parse(at))) return null;
  const text = formatDeadlineTime(at, current, mode);
  return <Tooltip content={exact}><time dateTime={at} title={exact} aria-label={`${text}; deadline ${exact}`} className={`deadline-badge${Date.parse(at) < current ? " is-overdue" : ""}${className ? ` ${className}` : ""}`}>{text}</time></Tooltip>;
}
