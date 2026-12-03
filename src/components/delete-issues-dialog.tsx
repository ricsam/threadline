import { useEffect, useRef, useState } from "react";
import type { DeletedIssue, Issue } from "../../shared/types";
import { api, ApiError, message } from "../lib/api";
import { useWorkspaceDraftGuard } from "../lib/workspace";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import "./delete-issues-dialog.css";

export type DeletionTarget = Pick<Issue, "id" | "number" | "title">;

function consequences(count: number) {
  const it = count === 1 ? "it" : "them";
  return `This permanently deletes ${count === 1 ? "the issue" : `these ${count} issues`} with ${count === 1 ? "its" : "their"} comments, change history, `
    + `board and view placements, and the uploaded files no other issue uses. Links and references to ${it} in other issues stop working. This cannot be undone.`;
}

/** Confirms and performs permanent deletion of one or more issues, all or none. */
export function DeleteIssuesDialog({ issues, unsavedChanges = false, onClose, onDeleted, onCloseAutoFocus }: {
  issues: DeletionTarget[];
  /** The open issue has unsaved edits or a comment draft, which deleting discards. */
  unsavedChanges?: boolean;
  onClose: () => void;
  /** Called once the server has deleted every issue; the dialog does not close itself. */
  onDeleted: (deleted: DeletedIssue[]) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  // Leaving the page while the request is in flight would hide its outcome.
  useWorkspaceDraftGuard(false, busy);
  const single = issues.length === 1 ? issues[0]! : null;
  async function remove() {
    if (submitting.current || !issues.length) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ deleted: DeletedIssue[] }>("/api/issues/delete", {
        method: "POST", body: JSON.stringify({ issueIds: issues.map((issue) => issue.id) }),
      });
      onDeleted(result.deleted);
    } catch (cause) {
      // The server deletes all or nothing; only a lost response leaves the outcome open.
      if (alive.current) setError(cause instanceof ApiError
        ? `${message(cause)} Nothing was deleted.`
        : `${message(cause)} The issues may or may not have been deleted; refresh the page to check before trying again.`);
    } finally {
      submitting.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return <Modal open className="delete-issues-dialog"
    title={single ? `Delete issue !${single.number}?` : `Delete ${issues.length} issues?`}
    description={consequences(issues.length)}
    onOpenChange={(open) => { if (!open && !submitting.current) onClose(); }}
    onCloseAutoFocus={onCloseAutoFocus}>
    <div className="form-stack">
      {single ? <p className="delete-issues-title"><strong>!{single.number}</strong> {single.title}</p>
        : <ul className="delete-issues-list" aria-label="Issues to delete">
          {issues.map((issue) => <li key={issue.id}><strong>!{issue.number}</strong> {issue.title}</li>)}
        </ul>}
      {unsavedChanges && <p className="delete-issues-warning" role="note">Your unsaved changes to this issue are discarded too.</p>}
      <ErrorNotice error={error} />
      <div className="form-actions">
        {/* The safe choice is focused; deleting takes a deliberate second step. */}
        <Button type="button" autoFocus variant="secondary" disabled={busy} onClick={() => { if (!submitting.current) onClose(); }}>Cancel</Button>
        <Button type="button" variant="danger" disabled={busy} onClick={() => void remove()}>
          {busy ? "Deleting…" : single ? "Delete issue" : `Delete ${issues.length} issues`}
        </Button>
      </div>
    </div>
  </Modal>;
}
