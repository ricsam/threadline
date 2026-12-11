import { useLayoutEffect, useState } from "react";
import type { Comment, Issue } from "../../shared/types";
import { useWorkspace } from "../lib/workspace";
import { api, message } from "../lib/api";
import { validateBody } from "../lib/validation";
import { RichEditor } from "../components/rich-editor";
import { Markdown } from "../components/markdown";
import { Button, ErrorNotice, Modal } from "../components/ui/primitives";
import { Avatar } from "../components/ui/avatar";
import { Tooltip } from "../components/ui/tooltip";
import { Pencil, Trash2 } from "lucide-react";
export function CommentItem({
  comment,
  readOnly = false,
  onUpdate,
  onDelete,
  onIssueChange,
  onPendingChange,
}: {
  comment: Comment;
  /** Archived projects keep comments visible but not editable. */
  readOnly?: boolean;
  onUpdate: (comment: Comment) => void;
  onDelete: () => void;
  onIssueChange: (issue: Issue) => void;
  onPendingChange: (id: string, pending: boolean) => void;
}) {
  const { user, users } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [body, setBody] = useState(comment.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = editing && body !== comment.body || busy;
  useLayoutEffect(() => {
    onPendingChange(comment.id, pending);
    return () => onPendingChange(comment.id, false);
  }, [comment.id, pending, onPendingChange]);
  const author = users.find((u) => u.id === comment.authorId);
  const allowed =
    !readOnly && (user.id === comment.authorId || user.role === "admin");
  async function save() {
    setBusy(true);
    setError("");
    try {
      validateBody(body);
      const result = await api<{ comment: Comment; issue: Issue }>(
        `/api/comments/${comment.id}`,
        { method: "PATCH", body: JSON.stringify({ body }) },
      );
      onUpdate(result.comment);
      onIssueChange(result.issue);
      setEditing(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ issue: Issue }>(`/api/comments/${comment.id}`, { method: "DELETE" });
      onDelete();
      onIssueChange(result.issue);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="comment">
      <Avatar name={author?.name} id={comment.authorId} size="large" className="comment-avatar" />
      <div className="comment-box">
        <header className="comment-header">
          <Avatar name={author?.name} id={comment.authorId} size="small" className="comment-header-avatar" />
          <strong>{author?.name || "Teammate"}</strong>
          <span className="comment-header-action">commented on</span>
          <time dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString()}>
            {new Date(comment.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
          </time>
          {allowed && !editing && (
            <span className="comment-header-actions">
              <Tooltip content="Edit comment"><button type="button" className="icon-button is-compact" aria-label="Edit comment"
                onClick={() => {
                  setBody(comment.body);
                  setError("");
                  setEditing(true);
                }}>
                <Pencil size={14} aria-hidden="true" />
              </button></Tooltip>
              <Tooltip content="Delete comment"><button type="button" className="icon-button is-compact" aria-label="Delete comment"
                onClick={() => {
                  setError("");
                  setDeleting(true);
                }}>
                <Trash2 size={14} aria-hidden="true" />
              </button></Tooltip>
            </span>
          )}
        </header>
        {!deleting && <ErrorNotice error={error} />}
        {editing ? (
          <div className="comment-body">
            <RichEditor
              value={body}
              onChange={setBody}
              mentionUsers={users}
              minimal
              placeholder="Edit comment…"
            />
            <div className="form-actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Cancel edit
              </Button>
              <Button
                disabled={busy || !body.trim()}
                onClick={() => void save()}
              >
                Save comment
              </Button>
            </div>
          </div>
        ) : (
          <div className="comment-body">
            <Markdown mentionUsers={users}>{comment.body}</Markdown>
          </div>
        )}
        <Modal
          title="Delete comment?"
          description="This removes the comment from the discussion and cannot be undone. Its content remains in the issue’s change history."
          open={deleting}
          onOpenChange={(v) => !busy && setDeleting(v)}
        >
          <ErrorNotice error={error} />
          <div className="form-actions">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setDeleting(false)}
            >
              Cancel
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              {busy ? "Deleting…" : "Confirm delete"}
            </Button>
          </div>
        </Modal>
      </div>
    </article>
  );
}
