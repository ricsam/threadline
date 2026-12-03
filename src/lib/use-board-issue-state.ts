import { useRef, useState } from "react";
import type { Issue } from "../../shared/types";
import { api, message } from "./api";
import { useWorkspace } from "./workspace";
import { useNotification } from "../components/ui/snackbar";

/** Issue permissions are independent of permission to arrange a saved board. */
export function useBoardIssueState({ beforeChange, blocked, onChanged, onError }: {
  beforeChange: (issue: Issue) => boolean;
  blocked: () => boolean;
  onChanged: (issue: Issue) => void;
  onError: (error: string) => void;
}) {
  const { projects, refresh } = useWorkspace();
  const notify = useNotification();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  function canChange(issue: Issue) {
    return issue.access === "full" && issue.state !== "draft"
      && !projects.find(project => project.id === issue.projectId)?.archivedAt;
  }
  async function change(issue: Issue) {
    if (running.current || blocked() || !canChange(issue) || !beforeChange(issue)) return;
    running.current = true;
    setBusy(true);
    onError("");
    const closing = issue.state === "open";
    try {
      const { issue: updated } = await api<{ issue: Issue }>(`/api/issues/${issue.id}${closing ? "/close" : ""}`, {
        method: closing ? "POST" : "PATCH",
        body: JSON.stringify(closing ? { reason: "completed" } : { state: "open" }),
      });
      onChanged(updated);
      notify(`Issue !${issue.number} ${closing ? "closed" : "reopened"}`);
      void refresh().catch((cause) =>
        onError(`Issue updated, but workspace counts could not refresh: ${message(cause)}`),
      );
    } catch (cause) {
      onError(`Could not ${closing ? "close" : "reopen"} issue !${issue.number}: ${message(cause)}`);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, running, canChange, change };
}
