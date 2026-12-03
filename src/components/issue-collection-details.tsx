import type { ReactNode, MouseEvent, KeyboardEvent } from "react";
import { issueReference, isIssueId } from "../../shared/issue-references";
import { useWorkspace } from "../lib/workspace";
import { Maximize2, Minimize2, X } from "lucide-react";
import type { IssuePreview } from "../lib/use-issue-preview";
import { IssueDetailPanel } from "./issue-detail-panel";
import { Button, ErrorNotice } from "./ui/primitives";

/** Shared sidebar/modal chrome; the collection supplies IssueDetails and its data callbacks. */
export function IssueCollectionDetails({ preview, inert, children }: {
  preview: IssuePreview;
  inert?: boolean;
  children: (panelActions: ReactNode) => ReactNode;
}) {
  const { selectedId, expanded, setExpanded, desktop, detailSidebar, separatorProps, closeDetails } = preview;
  const { workspace } = useWorkspace();
  function openIssueLink(event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ("button" in event && event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element) || !event.currentTarget.contains(target) || target.closest("[inert]")) return;
    const reference = target.closest<HTMLElement>("[data-issue-reference-id]");
    // Native anchors generate a click on Enter. Editable reference chips do not.
    if ("key" in event && (event.key !== "Enter" || !reference)) return;
    let number = reference?.dataset.issueReferenceId;
    if (!reference) {
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download")) return;
      let url: URL;
      try { url = new URL(link.href, window.location.href); } catch { return; }
      if (url.origin !== window.location.origin || url.username || url.password) return;
      const issue = issueReference(url.pathname.replace(/\/$/, ""));
      if (!issue || issue.workspaceSlug !== workspace?.slug) return;
      number = issue.number;
    }
    if (!number || !isIssueId(number)) return;
    event.preventDefault();
    // Capture before the rich editor or React Router handles the same link.
    event.stopPropagation();
    void preview.openLinkedIssue(number);
  }
  if (!preview.hasDetails) return null;
  const actions = <>
    <button type="button" className="icon-button issue-expand-button"
      title={expanded ? "Collapse to sidebar" : "Expand issue"}
      aria-label={expanded ? "Collapse to sidebar" : "Expand issue"}
      aria-expanded={expanded} aria-controls="issue-detail-sidebar"
      onClick={() => setExpanded((value) => !value)}>
      {expanded ? <Minimize2 size={15} strokeWidth={1.85} /> : <Maximize2 size={15} strokeWidth={1.85} />}
    </button>
    <Button type="button" variant="ghost" className="icon-button" title="Close issue details"
      aria-label="Close issue details" onClick={closeDetails}><X size={16} strokeWidth={1.85} /></Button>
  </>;
  return <IssueDetailPanel expanded={expanded} onCollapse={() => setExpanded(false)} panelRef={detailSidebar}>
    {desktop && !expanded && <div className="issue-sidebar-resizer" {...separatorProps} />}
    <div className="issue-detail-scroll" inert={inert} onClickCapture={openIssueLink} onKeyDownCapture={openIssueLink}>
      {(!selectedId || preview.openingLink) && <header className="issue-detail-header">
        <strong>{preview.openingLink ? "Loading issue…" : "Issue unavailable"}</strong>
        <div className="issue-window-actions">{actions}</div>
      </header>}
      {preview.openingLink && <p role="status" className="muted">Opening issue…</p>}
      <ErrorNotice error={preview.linkError} />
      {selectedId && <div inert={preview.openingLink}>{children(actions)}</div>}
    </div>
  </IssueDetailPanel>;
}
