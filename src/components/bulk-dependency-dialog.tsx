import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Issue, IssueReference } from "../../shared/types";
import { api, message } from "../lib/api";
import { useWorkspace, useWorkspaceDraftGuard } from "../lib/workspace";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import "./bulk-tag-dialog.css";
import "./bulk-dependency-dialog.css";

export type DependencyAction = "dependencies" | "parent";

/** Both directions use the same additive API: parents own the Markdown directive. */
export function BulkDependencyDialog({ issues, mode, existingIds = [], onSaved, onClose, onBusyChange, onCloseAutoFocus }: {
  issues: readonly IssueReference[];
  mode: DependencyAction;
  /** Issues already linked in this direction, such as one issue's current
   * prerequisites or dependents: listed, but they cannot be chosen again. */
  existingIds?: readonly string[];
  /** Receives the issues whose bodies were saved and the issues that were chosen. */
  onSaved: (issues: Issue[], chosen: Issue[]) => void;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
  /** Without a Radix trigger, the caller returns focus to the control that opened the dialog. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { projects } = useWorkspace();
  const [available, setAvailable] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const choiceName = useId();
  const parent = mode === "parent";
  // A single issue (an issue page or a canvas card menu) is named instead of counted.
  const single = issues.length === 1 ? `!${issues[0]!.number}` : null;
  const title = parent ? single ? "Make dependency of…" : "Make dependencies of…" : "Add dependencies";
  const existing = new Set(existingIds);
  useWorkspaceDraftGuard(false, busy);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void api<{ issues: Issue[] }>("/api/issues", { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setAvailable(data.issues);
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(message(cause));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);
  const candidates = available.filter(issue => issue.state !== "draft" && !issues.some(item => item.id === issue.id)
    && (!parent || issue.access === "full" && !projects.some(project => project.id === issue.projectId && project.archivedAt)));
  const chosen = candidates.filter(issue => selected.includes(issue.id) && !existing.has(issue.id));
  const normalized = query.trim().replace(/^!/, "").toLowerCase();
  const matches = candidates.filter(issue => `${issue.number} ${issue.title}`.toLowerCase().includes(normalized));
  const results = matches.slice(0, 50);
  const validation = issues.some(issue => issue.state === "draft") ? "Select published issues only; drafts cannot be dependencies."
    : issues.length > 1000 || chosen.length > 1000 ? "Select at most 1,000 issues at a time." : "";

  async function save(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || loading || loadError || validation || !chosen.length || !issues.length) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const selection = issues.map(issue => issue.id);
      const choices = chosen.map(issue => issue.id);
      const result = await api<{ issues: Issue[] }>("/api/issues/dependencies", {
        method: "POST",
        body: JSON.stringify({ issueIds: parent ? choices : selection, dependencyIds: parent ? selection : choices }),
      });
      onSaved(result.issues, chosen);
      onClose();
    } catch (cause) { setError(message(cause)); }
    finally { submitting.current = false; setBusy(false); }
  }

  return <Modal title={title} open description={parent
    ? single ? `Choose an existing issue that should depend on ${single}.` : `Choose an existing parent issue that should depend on all ${issues.length} selected issues.`
    : single ? `Choose the issues that ${single} should depend on.` : `Choose prerequisites for each of the ${issues.length} selected issues.`}
    onOpenAutoFocus={event => { event.preventDefault(); search.current?.focus(); }}
    onCloseAutoFocus={onCloseAutoFocus}
    onOpenChange={open => { if (!open && !submitting.current) onClose(); }}>
    <form className="form-stack bulk-dependency-dialog" onSubmit={save} aria-busy={busy}>
      <p className="muted">Adds the references to the dependency directive in {parent ? "the parent issue’s body" : single ? `${single}’s body` : "each selected issue’s body"}, or appends a Depends on line if there is none. Existing text and dependencies are preserved. {single ? `${single} itself is excluded to prevent a self-dependency.` : "Selected issues are excluded to prevent self-dependencies."}</p>
      <fieldset disabled={busy} className="bulk-tag-fields">
        <label>Search {parent ? "parent issues" : "dependencies"}
          <input ref={search} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Issue title or !number" />
        </label>
        {loading ? <p role="status">Loading issues…</p> : loadError ? <>
          <ErrorNotice error={loadError} /><Button type="button" variant="secondary" onClick={() => setRetry(value => value + 1)}>Retry loading issues</Button>
        </> : <>
          <div className="bulk-tag-options" role="group" aria-label={parent ? "Parent issues" : "Dependencies to add"}>
            {results.map(issue => {
              const linked = existing.has(issue.id);
              return <label className={`bulk-tag-option${linked ? " is-linked" : ""}`} key={issue.id}>
                <input type={parent ? "radio" : "checkbox"} name={choiceName} disabled={linked} checked={!linked && selected.includes(issue.id)} onChange={event => {
                  const checked = event.target.checked;
                  setSelected(current => parent ? [issue.id] : checked ? [...current, issue.id] : current.filter(id => id !== issue.id));
                }} />
                <span>!{issue.number} {issue.title}<small className="muted">{issue.state === "closed" ? "Closed" : "Open"}{issue.access !== "full" ? " · Read-only" : ""}
                  {linked && (parent ? ` · Already depends on ${single ?? "the selection"}` : " · Already a dependency")}</small></span>
              </label>;
            })}
          </div>
          {!matches.length && <p className="muted">No matching {parent ? "writable parent issues" : "published issues"} available.</p>}
          {matches.length > results.length && <p className="muted">Showing {results.length} of {matches.length} matches. Refine your search.</p>}
        </>}
        {chosen.length > 0 && <div className="bulk-dependency-chosen" role="group" aria-label="Chosen issues">
          {chosen.map(issue => <Button type="button" variant="secondary" key={issue.id} aria-label={`Remove !${issue.number} from selection`}
            onClick={() => setSelected(current => current.filter(id => id !== issue.id))}>!{issue.number} {issue.title} ×</Button>)}
        </div>}
      </fieldset>
      <p role="status" className="muted">{parent
        ? chosen.length ? `!${chosen[0]!.number} will depend on ${issues.map(issue => `!${issue.number}`).join(", ")}.` : "Choose one writable parent issue."
        : `${chosen.length} prerequisite${chosen.length === 1 ? "" : "s"} to add to ${single ?? `each of ${issues.length} issues`}.`}</p>
      <ErrorNotice error={validation || error} />
      <div className="form-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button disabled={busy || loading || !!loadError || !!validation || !chosen.length}>{busy ? "Adding…" : parent ? "Add to parent" : "Add dependencies"}</Button>
      </div>
    </form>
  </Modal>;
}
