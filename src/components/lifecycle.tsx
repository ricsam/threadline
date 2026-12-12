import { useEffect, useState } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
import type { IssueCloseReason, IssueState, Project } from "../../shared/types";
import { api, message } from "../lib/api";
import { closeReasonLabels } from "../lib/issue-close-reasons";
import { useWorkspace } from "../lib/workspace";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import { IssueStateIcon, issueStateKind } from "./issue-state-icon";

/** A closed issue's label says how it closed, so the state never rests on colour alone. */
const closedLabel = (reason: IssueCloseReason) => reason === "completed" ? "Closed" : closeReasonLabels[reason];

/** The issue state: a tinted pill with the state's icon and its name.
 * label: the pill (issue headers, previews).
 * inline: the same pill in a table cell.
 * icon: a compact pill for rows that list issues (relations, previews). */
export function IssueStateBadge({ state, closeReason, onReopen, disabled, variant = "label", size = "small" }: {
  state: IssueState;
  closeReason?: IssueCloseReason | null;
  onReopen?: () => void;
  disabled?: boolean;
  variant?: "label" | "inline" | "icon";
  size?: "small" | "medium";
}) {
  const reason = closeReason ?? "completed";
  const kind = issueStateKind(state, closeReason);
  const content = state === "draft" ? "Draft" : state === "closed" ? closedLabel(reason) : "Open";
  const title = state === "closed" ? `Closed as ${closeReasonLabels[reason].toLowerCase()}` : undefined;
  const className = `state-badge ${state} is-${kind}${variant === "icon" ? " is-compact" : ""}${size === "medium" ? " is-medium" : ""}`;
  const icon = <IssueStateIcon kind={kind} size={variant === "icon" ? 12 : size === "medium" ? 15 : 14} />;
  if (onReopen && state === "closed") {
    return <button type="button" className={`${className} state-badge-action`} title="Reopen issue" aria-label="Reopen issue" disabled={disabled} onClick={onReopen}>{icon}{content}</button>;
  }
  return <span className={className} title={title}>{icon}{content}</span>;
}

/** Marks closed work among tags, wherever open and closed issues appear together (board cards). */
export function ClosedTag({ closeReason }: { closeReason?: IssueCloseReason | null }) {
  const reason = closeReason ?? "completed";
  return (
    <span className={`tag closed-tag close-${reason}`} title={`Closed as ${closeReasonLabels[reason].toLowerCase()}`}>
      <IssueStateIcon kind={reason} size={11} />
      {closedLabel(reason)}
    </span>
  );
}

function useArchiveRequest(
  project: Project,
  onChange: (project: Project) => void,
) {
  const { refresh, updateProject } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function setArchived(archived: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ project: Project }>(
        `/api/projects/${encodeURIComponent(project.slug)}`,
        { method: "PATCH", body: JSON.stringify({ archived }) },
      );
      onChange(result.project);
      // Update navigation immediately; the refresh also reloads counts.
      updateProject(result.project);
      void refresh().catch((e) => setError(message(e)));
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, setArchived };
}

export function ArchiveProjectDialog({
  project,
  open,
  onOpenChange,
  onChange,
  onCloseAutoFocus,
}: {
  project: Project;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (project: Project) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { busy, error, setError, setArchived } = useArchiveRequest(
    project,
    onChange,
  );
  useEffect(() => {
    if (open) setError("");
  }, [open]);
  return (
    <Modal
      title="Archive project?"
      description={`${project.name} will be hidden from the sidebar and project list and become read-only. Its issues, comments and board are kept, and you can restore it at any time.`}
      open={open}
      onOpenChange={(value) => !busy && onOpenChange(value)}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className="form-stack">
        <ErrorNotice error={error} />
        <div className="form-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void setArchived(true).then((done) => done && onOpenChange(false))
            }
          >
            {busy ? "Archiving…" : "Archive project"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ArchiveProjectButton({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Archive size={15} />
        Archive
      </Button>
      <ArchiveProjectDialog
        project={project}
        open={open}
        onOpenChange={setOpen}
        onChange={onChange}
      />
    </>
  );
}

export function ArchivedProjectNotice({
  project,
  onChange,
}: {
  project: Project;
  onChange: (project: Project) => void;
}) {
  const { users } = useWorkspace();
  const { busy, error, setArchived } = useArchiveRequest(project, onChange);
  const by = users.find((u) => u.id === project.archivedById)?.name;
  return (
    <>
      <section className="archived-notice" aria-label="Archived project">
        <Archive size={18} />
        <div>
          <strong>This project is archived.</strong>
          <p>
            Archived{" "}
            {project.archivedAt &&
              new Date(project.archivedAt).toLocaleDateString()}
            {by && ` by ${by}`}. It’s read-only and hidden from the sidebar.
            Restore it to create issues, edit, comment or change the board.
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void setArchived(false)}
        >
          <ArchiveRestore size={15} />
          {busy ? "Restoring…" : "Restore project"}
        </Button>
      </section>
      <ErrorNotice error={error} />
    </>
  );
}
