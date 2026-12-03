import { useUnsavedChanges } from "./unsaved-changes";

/** Settings share the single router blocker with issue/comment/composer drafts.
 * Keep settings saves non-interruptible and protect query-string navigation too. */
export function useSettingsNavigationGuard(dirty: boolean, busy: boolean) {
  useUnsavedChanges(dirty, busy, true);
}
