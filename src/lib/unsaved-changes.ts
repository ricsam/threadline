import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useBlocker, useLocation } from "react-router-dom";
import { hasPendingWorkspaceWrites } from "./api";
import { issuePreviewNumber } from "./issue-preview-location";

const editors = new Set<symbol>();
const savingEditors = new Set<symbol>();
const searchEditors = new Set<symbol>();
const previewEditors = new Set<symbol>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const hasUnsavedChanges = () => editors.size > 0;
const changed = () => listeners.forEach(listener => listener());

/** Register only unsaved content or work in flight, not merely an open editor. */
export function useUnsavedChanges(dirty: boolean, busy = false, includeSearch = false, includePreview = false) {
  useLayoutEffect(() => {
    if (!dirty && !busy) return;
    const key = Symbol();
    editors.add(key);
    if (busy) savingEditors.add(key);
    if (includeSearch) searchEditors.add(key);
    if (includePreview) previewEditors.add(key);
    changed();
    return () => { editors.delete(key); savingEditors.delete(key); searchEditors.delete(key); previewEditors.delete(key); changed(); };
  }, [dirty, busy, includeSearch, includePreview]);
}

let confirmedThisAction = false;
/** Local preview handoffs, workspace switches and sign-out can also discard
 * drafts without changing routes. Share their confirmation with the router
 * during this synchronous action, never with the next user action. */
export function confirmUnsavedChanges() {
  if (savingEditors.size) { window.alert("Please wait for the current save to finish before leaving."); return false; }
  if (!hasUnsavedChanges() || confirmedThisAction) return true;
  if (!window.confirm("Discard unsaved changes and continue? A save already in progress may still complete.")) return false;
  confirmedThisAction = true;
  queueMicrotask(() => { confirmedThisAction = false; });
  return true;
}

function switchingWorkspace(current: string, next: string) {
  const slug = (path: string) => /^\/w\/([^/]+)(?:\/|$)/.exec(path)?.[1];
  return !!slug(next) && slug(current) !== slug(next);
}

/** One router blocker for all mounted drafts (including nested composers).
 * Let the router restore cancelled Back/Forward moves rather than patching
 * browser history or intercepting clicks, which misses programmatic navigation. */
export function UnsavedChangesGuard() {
  const dirty = useSyncExternalStore(subscribe, hasUnsavedChanges);
  const location = useLocation();
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    (currentLocation.pathname !== nextLocation.pathname
      || searchEditors.size > 0 && currentLocation.search !== nextLocation.search
      || previewEditors.size > 0 && issuePreviewNumber(currentLocation.hash) !== issuePreviewNumber(nextLocation.hash)) && (
      switchingWorkspace(currentLocation.pathname, nextLocation.pathname) && hasPendingWorkspaceWrites()
      || hasUnsavedChanges() && !confirmedThisAction
    ),
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    // Let React Router manage POP restoration and retrying the blocked move.
    // A denied transition never changes the mounted route or workspace API scope.
    if (switchingWorkspace(location.pathname, blocker.location.pathname) && hasPendingWorkspaceWrites()) {
      window.alert("Please wait for the current save to finish before switching workspaces.");
      blocker.reset();
    } else if (confirmUnsavedChanges()) blocker.proceed();
    else blocker.reset();
  }, [blocker, location.pathname]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  return null;
}
