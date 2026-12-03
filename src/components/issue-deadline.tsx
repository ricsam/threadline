import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CalendarClock } from "lucide-react";
import type { Issue, IssueDetail } from "../../shared/types";
import type { DeadlineConstraint, DeadlineConstraints } from "../../shared/issue-deadlines";
import { api, ApiError, message } from "../lib/api";
import { deadlineInputValue, parseDeadlineInput } from "../lib/deadline-input";
import { effectiveDeadlineAt, formatDeadlineDateTime } from "../lib/deadline-time";
import { issuePath } from "../lib/workspace";
import { DeadlineBadge } from "./deadline-badge";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import "./issue-deadline.css";

function Constraint({ constraint, kind, workspaceSlug }: { constraint: DeadlineConstraint; kind: "min" | "max"; workspaceSlug: string }) {
  return <li><strong>{kind === "min" ? "Earliest allowed" : "Latest allowed"}:</strong>{" "}
    <time dateTime={constraint.at}>{formatDeadlineDateTime(constraint.at)}</time>{" "}
    ({kind === "min" ? "child" : "parent"} deadline: {constraint.issue
      ? <Link to={issuePath({ ...constraint.issue, workspaceSlug })}>!{constraint.issue.number} {constraint.issue.title}</Link>
      : <span>unavailable issue</span>})</li>;
}

export function DeadlineBounds({ constraints, workspaceSlug }: { constraints: DeadlineConstraints; workspaceSlug: string }) {
  return <ul className="deadline-bounds">
    {constraints.min && <Constraint constraint={constraints.min} kind="min" workspaceSlug={workspaceSlug} />}
    {constraints.max && <Constraint constraint={constraints.max} kind="max" workspaceSlug={workspaceSlug} />}
    {!constraints.min && !constraints.max && <li>No parent or child deadline constraints.</li>}
  </ul>;
}

/** A separate metadata save must never replace an unsaved issue-body draft. */
export function IssueDeadlineControl({ issue, readOnly, disabled, onSaved, onStateChange }: {
  issue: Issue; readOnly: boolean; disabled: boolean; onSaved: (issue: Issue) => void;
  onStateChange: (state: { dirty: boolean; busy: boolean }) => void;
}) {
  const [open, setOpen] = useState(false);
  const deadline = issue.deadline;
  const at = effectiveDeadlineAt(issue);
  const inherited = !!deadline?.inherited;
  return <div className="issue-deadline-control">
    {at ? inherited ? deadline?.source ? <Link className="deadline-source-link"
      aria-label={`Deadline inherited from !${deadline.source.number} ${deadline.source.title}`}
      to={issuePath({ ...deadline.source, workspaceSlug: issue.workspaceSlug })}>
      <CalendarClock size={12} strokeWidth={1.85} className="deadline-inline-icon" aria-hidden="true" />
      <DeadlineBadge at={at} mode="relative" />
    </Link> : <><CalendarClock size={12} strokeWidth={1.85} className="deadline-inline-icon" aria-hidden="true" /><DeadlineBadge at={at} mode="relative" /><small className="muted">Inherited</small></>
      : readOnly ? <span className="issue-deadline-readonly"><CalendarClock size={12} strokeWidth={1.85} aria-hidden="true" /><DeadlineBadge at={at} mode="relative" /></span>
        : <button type="button" className="deadline-edit-button" aria-label="Edit deadline" disabled={disabled} onClick={() => setOpen(true)}><CalendarClock size={12} strokeWidth={1.85} className="deadline-inline-icon" aria-hidden="true" /><DeadlineBadge at={at} mode="relative" /></button>
      : readOnly ? <span className="issue-deadline-readonly muted"><CalendarClock size={12} strokeWidth={1.85} aria-hidden="true" />No deadline</span>
        : <button type="button" className="issue-deadline-trigger" disabled={disabled} aria-label="Set deadline" title="Set deadline" onClick={() => setOpen(true)}><CalendarClock size={12} strokeWidth={1.85} aria-hidden="true" /><span>Set deadline</span></button>}
    {!readOnly && at && inherited && <Button type="button" variant="ghost" className="deadline-override-btn" disabled={disabled} onClick={() => setOpen(true)}>Set own</Button>}
    {open && <DeadlineDialog issue={issue} disabled={readOnly || disabled} onClose={() => setOpen(false)} onSaved={onSaved} onStateChange={onStateChange} />}
  </div>;
}

function DeadlineDialog({ issue, disabled, onClose, onSaved, onStateChange }: {
  issue: Issue; disabled: boolean; onClose: () => void; onSaved: (issue: Issue) => void;
  onStateChange: (state: { dirty: boolean; busy: boolean }) => void;
}) {
  const inputId = useId();
  const [baseline, setBaseline] = useState(issue);
  const [value, setValue] = useState(issue.deadlineAt ? deadlineInputValue(issue.deadlineAt) : "");
  const [constraints, setConstraints] = useState<DeadlineConstraints | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const inFlight = useRef(false);
  const dirty = (() => {
    if (!value) return !!baseline.deadlineAt;
    try { return parseDeadlineInput(value, baseline.deadlineAt) !== (baseline.deadlineAt ?? null); }
    catch { return true; }
  })();
  useEffect(() => {
    onStateChange({ dirty, busy: saving });
    return () => onStateChange({ dirty: false, busy: false });
  }, [dirty, saving, onStateChange]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      api<DeadlineConstraints>(`/api/issues/${issue.id}/deadline`, { signal: controller.signal }),
      api<IssueDetail>(`/api/issues/${issue.id}`, { signal: controller.signal }),
    ]).then(([bounds, detail]) => {
      if (controller.signal.aborted) return;
      setConstraints(bounds);
      setBaseline(detail.issue);
      setValue(detail.issue.deadlineAt ? deadlineInputValue(detail.issue.deadlineAt) : "");
    }).catch(cause => { if (!controller.signal.aborted) setError(message(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [issue.id, reload]);

  function close() {
    if (inFlight.current || saving) return;
    if (dirty && !window.confirm("Discard the unsaved deadline change?")) return;
    onClose();
  }
  async function save(deadlineAt: string | null) {
    if (loading || disabled || inFlight.current || !constraints) return;
    setError("");
    if (deadlineAt && (constraints.min && Date.parse(deadlineAt) < Date.parse(constraints.min.at)
      || constraints.max && Date.parse(deadlineAt) > Date.parse(constraints.max.at))) {
      setError("Deadline is outside the allowed range. Use the earliest/latest deadlines below.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      const updated = await api<Issue>(`/api/issues/${issue.id}/deadline`, {
        method: "PATCH", body: JSON.stringify({ deadlineAt, expectedUpdatedAt: baseline.updatedAt }),
      });
      onSaved(updated);
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError && cause.data?.deadlineConstraints) setConstraints(cause.data.deadlineConstraints as DeadlineConstraints);
      setError(message(cause));
    } finally { inFlight.current = false; setSaving(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    try {
      if (!value) throw new Error("Choose a deadline date and time, or remove the own deadline.");
      void save(parseDeadlineInput(value, baseline.deadlineAt));
    } catch (cause) { setError(message(cause)); }
  }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return <Modal open title="Issue deadline" description="Set a date and time for this issue. Children inherit it unless they have an earlier deadline." onOpenChange={open => { if (!open) close(); }} className="deadline-dialog">
    <form className="form-stack" onSubmit={submit} noValidate>
      <ErrorNotice error={error} />
      {loading && <p role="status" className="muted">Loading deadline constraints…</p>}
      <label htmlFor={inputId}>Deadline date and time</label>
      <input id={inputId} type="datetime-local" step="1" value={value}
        disabled={loading || saving || disabled} aria-describedby={`${inputId}-zone ${inputId}-bounds`}
        onChange={event => { setValue(event.target.value); setError(""); }} />
      <p id={`${inputId}-zone`} className="muted">Your timezone: {timezone}. Equal parent and child deadlines are allowed.</p>
      <div id={`${inputId}-bounds`}>
        {constraints && <DeadlineBounds constraints={constraints} workspaceSlug={issue.workspaceSlug} />}
      </div>
      {!baseline.deadlineAt && baseline.deadline && <p className="muted">Currently inherited: <time dateTime={baseline.deadline.at}>{formatDeadlineDateTime(baseline.deadline.at)}</time>. An own deadline can be earlier, but not later.</p>}
      {!!baseline.deadlineAt && <p className="muted">Removing your own deadline restores inheritance from any parent deadline; it does not remove the parent’s deadline.</p>}
      <div className="deadline-dialog-actions">
        <Button type="button" variant="ghost" disabled={loading || saving} onClick={() => { if (!dirty || window.confirm("Discard this deadline edit and reload the latest deadline?")) setReload(value => value + 1); }}>Reload latest</Button>
        {!!baseline.deadlineAt && <Button type="button" variant="secondary" disabled={loading || saving || disabled || !constraints} onClick={() => void save(null)}>Remove own deadline</Button>}
        <Button type="button" variant="secondary" disabled={saving} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={loading || saving || disabled || !value || !constraints}>{saving ? "Saving…" : "Save deadline"}</Button>
      </div>
    </form>
  </Modal>;
}
