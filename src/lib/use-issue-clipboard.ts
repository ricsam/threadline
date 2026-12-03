import { createElement, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Issue } from "../../shared/types";
import type { ExternalLink } from "../../shared/plugins";
import { ToastViewport, useNotification } from "../components/ui/snackbar";
import { issuesToMarkdown } from "./issue-clipboard";
import { useWorkspace } from "./workspace";

const nativeCopyTarget = 'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]';

/** Native copy events support Cmd/Ctrl+C and browser Copy without a permission prompt.
 * Scope to the collection/toolbar so an open detail editor or another list keeps Copy.
 */
export function useIssueClipboard(scope: RefObject<HTMLElement | null>, issues: readonly Issue[], lanes?: ReadonlyMap<string, { label: string }>) {
  const toolbar = useRef<HTMLDivElement>(null);
  const { projects, users } = useWorkspace();
  const notify = useNotification();
  const inFlight = useRef(false);
  const [notice, setNotice] = useState<{ message: string; variant: "success" | "error"; id: number } | null>(null);
  const sequence = useRef(0);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const feedback = (message: string, variant: "success" | "error" = "success") => {
    // The global snackbar is aria-hidden by modal focus isolation. Render inside
    // the selection toolbar instead when this is the unassigned-issues dialog.
    if (scope.current?.closest('[role="dialog"]')) setNotice({ message, variant, id: ++sequence.current });
    else notify(message, variant);
  };
  // ExternalLinks refreshes independently of the issue list. Track those visible card
  // projections as well, so newly linked PRs/status changes match what the user sees.
  const externalLinks = useRef(new Map<string, readonly ExternalLink[]>());
  const mountedCards = useRef(new Set<string>());
  const selectedIds = useRef(new Set<string>());
  selectedIds.current = new Set(issues.map(issue => issue.id));
  const onExternalLinksChange = useCallback((id: string, links: readonly ExternalLink[] | null) => {
    if (links) {
      mountedCards.current.add(id);
      externalLinks.current.set(id, links);
    } else {
      mountedCards.current.delete(id);
      // Table selections can span pages; preserve the last displayed PR snapshot
      // for selected rows after their cells unmount during pagination.
      if (!selectedIds.current.has(id)) externalLinks.current.delete(id);
    }
  }, []);
  useEffect(() => {
    for (const id of externalLinks.current.keys()) {
      if (!selectedIds.current.has(id) && !mountedCards.current.has(id)) externalLinks.current.delete(id);
    }
  }, [issues]);
  const markdown = () => issuesToMarkdown(issues, { origin: window.location.origin, projects, users, lanes, externalLinks: externalLinks.current });
  const success = () => feedback(`${issues.length} ${issues.length === 1 ? "issue" : "issues"} copied to clipboard.`);
  const failure = () => feedback("Could not copy issues. Allow clipboard access and try again, or press Cmd/Ctrl+C with the issues selected.", "error");
  useEffect(() => {
    if (!issues.length) return;
    const copy = (event: ClipboardEvent) => {
      const element = scope.current;
      if (event.defaultPrevented || !event.clipboardData || !element || !element.getClientRects().length || element.closest('[inert], [aria-hidden="true"]')) return;
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (!target || target.closest(nativeCopyTarget) || window.getSelection()?.toString()) return;
      if (!element.contains(target) && !toolbar.current?.contains(target)) {
        // Clicking a card surface or dragging a canvas selection may leave focus on body.
        if (target !== document.body || [...document.querySelectorAll('[role="dialog"], [role="menu"], [popover]:popover-open')].some(overlay => overlay.getClientRects().length)) return;
      }
      // Portal events and unrelated modal controls must never copy the background list.
      const dialog = target.closest('[role="dialog"]');
      if (dialog && !dialog.contains(element)) return;
      try {
        event.clipboardData.setData("text/plain", markdown());
        event.preventDefault();
        success();
      } catch { failure(); }
    };
    window.addEventListener("copy", copy);
    return () => window.removeEventListener("copy", copy);
  }, [scope, issues, lanes, projects, users, notify]);
  const copy = async () => {
    if (!issues.length || inFlight.current) return;
    inFlight.current = true;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(markdown());
      success();
    } catch { failure(); }
    finally { inFlight.current = false; }
  };
  return { copy, toolbar, onExternalLinksChange, feedback: notice ? createElement(ToastViewport, {
    inline: true, message: notice.message, variant: notice.variant, announcementId: notice.id, onDismiss: dismissNotice,
  }) : null };
}
