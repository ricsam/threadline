import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Issue, IssueDetail } from "../../shared/types";
import { api, message } from "./api";
import { issuePath } from "./workspace";
import { useDesktopIssues } from "./use-desktop-issues";
import { useIssueSidebarWidth } from "./use-issue-sidebar-width";
import { confirmUnsavedChanges } from "./unsaved-changes";
import { issuePreviewNumber } from "./issue-preview-location";

/** Shared collection preview lifecycle. Issue data and mutations stay in the adapter. */
export function useIssuePreview({ issues, blocked, canNavigateAway }: {
  issues: Issue[];
  blocked?: () => boolean;
  canNavigateAway?: () => boolean;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const desktop = useDesktopIssues();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const pending = useRef(false);
  const selectedIssue = useRef<Issue | null>(null);
  const requestedIssue = useRef<{ issue: Issue; source?: HTMLAnchorElement | null; focus: boolean } | null>(null);
  const linkedRequest = useRef<AbortController | null>(null);
  const [openingLink, setOpeningLink] = useState(false);
  const [linkError, setLinkError] = useState("");
  const isBlocked = useRef(blocked);
  isBlocked.current = blocked;
  const availableIssues = useRef(issues);
  availableIssues.current = issues;
  const focusDetails = useRef(true);
  const opener = useRef<HTMLAnchorElement | null>(null);
  const openerId = useRef<string | null>(null);
  const detailSidebar = useRef<HTMLElement | null>(null);
  const collection = useRef<HTMLDivElement | null>(null);
  const { width: sidebarWidth, resizing, separatorProps } = useIssueSidebarWidth(
    detailSidebar, desktop && !!selectedId && !expanded,
  );
  const onPendingChange = useCallback((value: boolean) => { pending.current = value; }, []);
  const canLeaveDetails = useCallback(() => !pending.current || confirmUnsavedChanges(), []);
  useEffect(() => { if (!selectedId) setExpanded(false); }, [selectedId]);
  useEffect(() => {
    if (selectedId) {
      if (focusDetails.current) detailSidebar.current?.focus({ preventScroll: true });
    } else if (opener.current) {
      const currentLink = openerId.current ? collection.current?.querySelector<HTMLAnchorElement>(`a[data-issue-id="${CSS.escape(openerId.current)}"]`) : null;
      const visibleLink = currentLink && !currentLink.closest("[hidden]") ? currentLink : null;
      const expandLane = currentLink?.closest(".board-column.is-collapsed")?.querySelector<HTMLButtonElement>(".board-lane-menu-trigger");
      const target = visibleLink || expandLane || (opener.current.isConnected && !opener.current.closest("[hidden]") ? opener.current : collection.current);
      target?.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [selectedId]);
  const previousDesktop = useRef(desktop);
  useEffect(() => {
    const shrank = previousDesktop.current && !desktop;
    previousDesktop.current = desktop;
    // Only a viewport transition navigates; collapsing a modal preserves its draft.
    if (shrank && selectedId && !expanded && canLeaveDetails()) {
      const selected = issues.find(issue => issue.id === selectedId) ?? selectedIssue.current;
      if (selected && canNavigateAway?.() !== false) navigate(issuePath(selected));
    }
  }, [desktop, selectedId, expanded, navigate, canLeaveDetails, issues, canNavigateAway]);
  const cancelLinkedIssue = useCallback(() => {
    linkedRequest.current?.abort();
    linkedRequest.current = null;
    setOpeningLink(false);
    setLinkError("");
  }, []);
  function setPreviewHash(number: number | null, replace = false) {
    const hash = number === null ? "" : `#issue-${number}`;
    navigate({ pathname: location.pathname, search: location.search, hash }, {
      replace: replace || hash === location.hash, state: location.state, preventScrollReset: true,
    });
  }
  /** For a mutation whose caller has already checked canLeaveDetails.
   * Replace its entry so Back does not reopen a preview dismissed by the mutation. */
  function dismissDetails(replace = true) {
    requestedIssue.current = null;
    setPreviewHash(null, replace);
  }
  function closeDetails() {
    if (blocked?.() || !canLeaveDetails()) return;
    dismissDetails(false);
  }
  // Router-owned history is the source of truth for reloads, Back/Forward and
  // returning to a collection. Never push another entry while restoring one.
  // Collection refreshes must not restart a lookup or discard the active draft.
  useEffect(() => {
    cancelLinkedIssue();
    const number = issuePreviewNumber(location.hash);
    if (!number) {
      selectedIssue.current = null;
      setSelectedId(null);
      pending.current = false;
      return;
    }
    const requested = requestedIssue.current?.issue.number === Number(number) ? requestedIssue.current : null;
    requestedIssue.current = null;
    if (String(selectedIssue.current?.number) === number) return;
    const controller = new AbortController();
    linkedRequest.current = controller;
    const select = (issue: Issue) => {
      if (controller.signal.aborted) return;
      if (!desktop) {
        navigate(issuePath(issue), { replace: true });
        return;
      }
      selectedIssue.current = issue;
      pending.current = false;
      focusDetails.current = requested?.focus ?? true;
      if (requested && requested.source !== undefined) {
        opener.current = requested.source;
        openerId.current = issue.id;
      }
      setSelectedId(issue.id);
    };
    const known = requested?.issue ?? availableIssues.current.find(issue => String(issue.number) === number);
    if (known) select(known);
    else {
      setOpeningLink(true);
      void api<IssueDetail>(`/api/issues/by-number/${number}`, { signal: controller.signal })
        .then(({ issue }) => select(issue))
        .catch(cause => {
          if (!controller.signal.aborted) setLinkError(`Could not open issue !${number}: ${message(cause)}`);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            linkedRequest.current = null;
            setOpeningLink(false);
          }
        });
    }
    return () => controller.abort();
  }, [location.key, location.hash, desktop, navigate, cancelLinkedIssue]);
  useEffect(() => () => linkedRequest.current?.abort(), []);
  /** For creation-dialog handoff after its own leave guard. */
  function showDetails(issue: Issue, source: HTMLAnchorElement | null, focus = true) {
    requestedIssue.current = { issue, source, focus };
    setPreviewHash(issue.number);
  }
  /** Resolve workspace-local numbers, including issues outside this collection.
   * Keep the current draft live until lookup succeeds and the user agrees to leave. */
  async function openLinkedIssue(number: string) {
    if (isBlocked.current?.()) return;
    cancelLinkedIssue();
    const controller = new AbortController();
    linkedRequest.current = controller;
    setOpeningLink(true);
    try {
      const { issue } = await api<IssueDetail>(`/api/issues/by-number/${number}`, { signal: controller.signal });
      if (controller.signal.aborted || isBlocked.current?.()
        || issue.id === selectedId && issuePreviewNumber(location.hash) === String(issue.number)
        || !canLeaveDetails()) return;
      // Keep the original collection opener for focus restoration on close.
      requestedIssue.current = { issue, focus: true };
      setPreviewHash(issue.number);
    } catch (cause) {
      if (!controller.signal.aborted) setLinkError(`Could not open the linked issue: ${message(cause)}`);
    } finally {
      if (!controller.signal.aborted) {
        linkedRequest.current = null;
        setOpeningLink(false);
      }
    }
  }
  function openDetails(event: MouseEvent<HTMLAnchorElement>, issue: Issue) {
    if (!desktop || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (blocked?.()) return;
    if (selectedId === issue.id && issuePreviewNumber(location.hash) === String(issue.number)) {
      cancelLinkedIssue();
      return;
    }
    if (!canLeaveDetails()) return;
    showDetails(issue, event.currentTarget, false);
  }
  function navigateIssue(issue: Issue, source: HTMLAnchorElement) {
    if (blocked?.()) return false;
    if (selectedId === issue.id && issuePreviewNumber(location.hash) === String(issue.number)) {
      cancelLinkedIssue();
      return true;
    }
    if (!canLeaveDetails()) return false;
    if (desktop) showDetails(issue, source, false);
    else {
      if (canNavigateAway?.() === false) return false;
      pending.current = false;
      navigate(issuePath(issue));
    }
    return true;
  }
  return {
    selectedId, hasDetails: !!selectedId || openingLink || !!linkError,
    desktop, expanded, setExpanded, collection, detailSidebar,
    sidebarWidth, resizing, separatorProps,
    controls: desktop && selectedId ? "issue-detail-sidebar" : undefined,
    openDetails, navigateIssue, canLeaveDetails, closeDetails, dismissDetails,
    onPendingChange, showDetails, openLinkedIssue, openingLink, linkError,
  };
}

export type IssuePreview = ReturnType<typeof useIssuePreview>;
