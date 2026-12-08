import { EXTERNAL_LINKS_BATCH_LIMIT, type ExternalLink } from "../../shared/plugins";
import type { IssueBadge, IssueLinksBatch } from "../../shared/annotations";
import { api } from "./api";

/**
 * Plugin links (r5d work, pull requests) and the badges tools attach of every issue
 * a page shows, refreshed together: one request every 10 seconds for all cards, rows
 * and open issues, instead of one per issue. Refreshing pauses while the page is
 * hidden and catches up as soon as it is visible again.
 */
export const EXTERNAL_LINKS_REFRESH_MS = 10_000;

type Listener = (links: ExternalLink[], badges: IssueBadge[]) => void;
const listeners = new Map<string, Set<Listener>>();
/** Issues that no longer exist or can no longer be read stay gone while shown. */
const gone = new Set<string>();
/** Issues to fetch in the next request, ahead of the regular refresh. */
const due = new Set<string>();
/** The latest links of each issue, so a view shown again moments after a
 * refresh (a board card moving into a group remounts, say) needs no request. */
const recent = new Map<string, { links: ExternalLink[]; badges: IssueBadge[]; at: number }>();
/** Issues of the request in progress: a view shown meanwhile gets its answer. */
const inflight = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let lastRefresh = 0;

const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

function notify(id: string, links: ExternalLink[], badges: IssueBadge[]) {
  recent.set(id, { links, badges, at: Date.now() });
  for (const listener of [...(listeners.get(id) ?? [])]) listener(links, badges);
}

function schedule(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void run(), delay);
}
const scheduleRegular = () => schedule(Math.max(0, lastRefresh + EXTERNAL_LINKS_REFRESH_MS - Date.now()));

async function run() {
  timer = undefined;
  if (running) return;
  if (hidden()) return; // visibilitychange restarts it
  const regular = Date.now() - lastRefresh >= EXTERNAL_LINKS_REFRESH_MS;
  const ids = [...(regular ? listeners.keys() : due)].filter((id) => listeners.has(id) && !gone.has(id));
  due.clear();
  if (regular) lastRefresh = Date.now();
  running = true;
  try {
    for (let start = 0; start < ids.length; start += EXTERNAL_LINKS_BATCH_LIMIT) {
      const chunk = ids.slice(start, start + EXTERNAL_LINKS_BATCH_LIMIT);
      for (const id of chunk) inflight.add(id);
      try {
        const result = await api<IssueLinksBatch>(`/api/issues/external-links?ids=${chunk.join(",")}`);
        for (const id of result.missing) { gone.add(id); notify(id, [], []); }
        // Servers without annotations send no badges.
        for (const [id, links] of Object.entries(result.links)) notify(id, links, result.badges?.[id] ?? []);
      } catch (error) {
        // A workspace switch aborts the request; its pages unmount anyway.
        if (error instanceof DOMException && error.name === "AbortError") continue;
        // As before, links that cannot be confirmed are not shown.
        for (const id of chunk) notify(id, [], []);
      } finally {
        inflight.clear();
      }
    }
  } finally {
    running = false;
  }
  for (const [id, entry] of recent) if (!listeners.has(id) && Date.now() - entry.at >= EXTERNAL_LINKS_REFRESH_MS) recent.delete(id);
  if (!listeners.size) return;
  if (due.size) schedule(0);
  else scheduleRegular();
}

/** Request a refresh of these issues' links now, for example after linking work. */
export function refreshExternalLinks(...ids: string[]) {
  for (const id of ids) { gone.delete(id); recent.delete(id); due.add(id); }
  if (!running) schedule(0);
}

/** Follow an issue's links while it is shown. A newly shown issue is fetched
 * right away, batched with others shown at the same moment. */
export function subscribeExternalLinks(id: string, listener: Listener): () => void {
  let set = listeners.get(id);
  const shown = !!set;
  if (!set) listeners.set(id, set = new Set());
  set.add(listener);
  const known = recent.get(id);
  if (known && Date.now() - known.at < EXTERNAL_LINKS_REFRESH_MS) {
    listener(known.links, known.badges);
    if (timer === undefined && !running) scheduleRegular();
  } else if (!shown && !inflight.has(id)) {
    // Newly shown, or shown again after it was gone: try once more, as a newly
    // mounted view did.
    gone.delete(id);
    due.add(id);
    if (!running) schedule(0);
  }
  return () => {
    set!.delete(listener);
    if (set!.size) return;
    listeners.delete(id);
    due.delete(id);
    if (!listeners.size) { clearTimeout(timer); timer = undefined; }
  };
}

export const EXTERNAL_LINKS_CHANGED_EVENT = "threadline:external-links-changed";

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!hidden() && listeners.size && !running) schedule(0);
  });
}
if (typeof window !== "undefined") {
  window.addEventListener(EXTERNAL_LINKS_CHANGED_EVENT, (event: Event) => {
    const id = (event as CustomEvent).detail;
    if (typeof id === "string" && listeners.has(id)) refreshExternalLinks(id);
  });
}
