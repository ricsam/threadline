import { useCallback, useEffect, useRef, useState } from "react";
import { Link2 } from "lucide-react";
import type { Issue } from "../../shared/types";
import type { IssueBacklinks } from "../../shared/issue-backlinks";
import { api, message } from "../lib/api";
import { Button, ErrorNotice } from "./ui/primitives";
import { IssueRelationshipList, type RelationshipActionsProps } from "./issue-relationship-list";
import "./issue-backlinks.css";

/** Incoming links are derived from saved content and current duplicate closures. */
export function IssueBacklinksSection({ issue, disabled, revision, canNavigate, onIssuesChanged, onBoardChanged, onBusyChange, canEditDependencies }: RelationshipActionsProps & {
  issue: Issue;
  disabled: boolean;
  revision: number;
  canNavigate: () => boolean;
}) {
  const [result, setResult] = useState<IssueBacklinks | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const next = await api<IssueBacklinks>(`/api/issues/${issue.id}/backlinks`, { signal: controller.signal });
      if (!controller.signal.aborted) setResult(next);
    } catch (cause) {
      if (!controller.signal.aborted) setError(message(cause));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [issue.id]);
  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load, revision, issue.projectId, issue.state]);

  return <section className="issue-backlinks" aria-label="Referenced by" aria-busy={loading}>
    <div className="backlinks-heading">
      <h2><Link2 size={14} strokeWidth={1.85} aria-hidden="true" /> Referenced by {result && result.references.length > 0 && <span className="count">{result.references.length}</span>}</h2>
      <Button type="button" variant="ghost" disabled={disabled || loading} onClick={() => void load()}>Refresh</Button>
    </div>
    <ErrorNotice error={error ? `Could not load references: ${error}` : ""} />
    {loading && <p className="muted relations-empty-note" role="status">Loading references…</p>}
    {result && (result.references.length ? <IssueRelationshipList items={result.references} label="Referenced by"
      workspaceSlug={issue.workspaceSlug} canEditDependencies={canEditDependencies} disabled={disabled || loading || !!error} canNavigate={canNavigate}
      onBusyChange={onBusyChange} onBoardChanged={onBoardChanged}
      onIssuesChanged={updated => {
        setResult(current => current && { references: current.references.map(row => {
          const change = updated.find(item => item.id === row.id);
          return change ? { ...row, title: change.title, state: change.state, access: change.access, projectId: change.projectId,
            duplicate: change.closeReason === "duplicate" && change.duplicateOfId === issue.id } : row;
        }) });
        onIssuesChanged?.(updated);
      }} /> : <p className="muted relations-empty-note">No incoming references yet.</p>)}
  </section>;
}
