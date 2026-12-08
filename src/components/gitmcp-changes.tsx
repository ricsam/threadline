import { useState } from "react";
import type { PluginAdminSettings } from "../../shared/plugins";
import { api, message } from "../lib/api";
import { Button, ErrorNotice } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";

/** How the git-mcp plugin links merge and pull requests and closes issues, with its check-now action. */
export function GitMcpChanges({ plugin, endpoint, canEdit }: { plugin: PluginAdminSettings; endpoint: string; canEdit: boolean }) {
  const notify = useNotification();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const server = typeof plugin.values.baseUrl === "string" && plugin.values.baseUrl ? plugin.values.baseUrl.replace(/\/+$/, "") : "https://git.example.com";

  async function poll() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await api(`${endpoint}/gitmcp/poll`, { method: "POST", body: "{}" });
      notify("git-mcp link and merge check completed.");
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <section className="github-pull-requests" aria-label="git-mcp merge and pull requests">
    <h3>Link resolving merge and pull requests and close issues</h3>
    <p className="muted">Add <code>closed by {server}/namespace/repository/merge-requests/12</code> (or <code>…/pulls/12</code> for a pull request from a fork) anywhere in a Threadline issue body or comment, including edits. This is case-insensitive and needs no separate line. Only changes in the project's configured repository on this git-mcp server are linked. Read-only checks show Open, Draft, Closed or Merged status; adding the text alone never closes the issue.</p>
    <p className="muted">Alternatively, in the merge or pull request's description, put the canonical Threadline issue URL on its own line, such as <code>Closes https://your-threadline.example/w/workspace/issues/12</code>. Use one reference per line. A merge into the mapped repository's default branch links the change and closes matching issues of this workspace.</p>
    <p className="muted">Checks run about every minute, recover existing directives and refresh saved links. Issue creation, body edits and comment creation or edits also try to link early. Removing a directive prevents new closure through that directive, but keeps the saved link. Only merges after mapping activation qualify (changing the base URL starts every mapping again); a previously processed merge never closes an issue again, even if a link is added afterward.</p>
    <p className="muted">Checks use the permissions of the workspace administrator who saved the settings. That account must remain an administrator of this workspace and keep Full access to each mapped project. Draft issues and archived projects are never changed. This plugin never writes to git-mcp. Configuration and access errors are redacted.</p>
    <ErrorNotice error={error} />
    {canEdit && <Button type="button" variant="secondary" disabled={busy || !plugin.enabled} onClick={() => void poll()}>{busy ? "Checking…" : "Check links and merges now"}</Button>}
  </section>;
}
