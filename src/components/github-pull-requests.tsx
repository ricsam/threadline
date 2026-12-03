import { useState } from "react";
import type { PluginAdminSettings } from "../../shared/plugins";
import { api, message } from "../lib/api";
import { Button, ErrorNotice } from "./ui/primitives";
import { useNotification } from "./ui/snackbar";

export function GithubPullRequests({ plugin, endpoint, canEdit }: { plugin: PluginAdminSettings; endpoint: string; canEdit: boolean }) {
  const notify = useNotification();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function poll() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await api(`${endpoint}/github/poll`, { method: "POST", body: "{}" });
      notify("GitHub PR link and merge check completed.");
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <section className="github-pull-requests" aria-label="GitHub pull requests">
    <h3>Link resolving pull requests and close issues</h3>
    <p className="muted">Add <code>closed by https://github.com/owner/repo/pull/123</code> anywhere in a Threadline issue body or comment, including edits. This is case-insensitive and needs no separate line. Only PRs in the project's configured repository are linked. GitHub read-only checks show Open, Draft, Closed or Merged status; adding the text alone never closes the issue.</p>
    <p className="muted">Alternatively, in the pull request body, put the canonical Threadline issue URL on its own line, such as <code>Closes https://your-threadline.example/w/workspace/issues/12</code>. Use one reference per line. A qualifying merge into the mapped repository's default branch links the PR and closes matching issues of this workspace.</p>
    <p className="muted">Checks run about every minute, recover existing directives and refresh saved links. Issue creation, body edits and comment creation or edits also try to link early. Removing a directive prevents new closure through that directive, but keeps the saved link. Only merges after mapping activation qualify; a previously processed merge never closes an issue again, even if a link is added afterward.</p>
    <p className="muted">Checks use the permissions of the workspace administrator who saved the settings. That account must remain an administrator of this workspace and keep Full access to each mapped project. Draft issues and archived projects are never changed. This plugin does not import or synchronize GitHub issues or boards, and never writes to GitHub. Configuration and access errors are redacted.</p>
    <ErrorNotice error={error} />
    {canEdit && <Button type="button" variant="secondary" disabled={busy || !plugin.enabled} onClick={() => void poll()}>{busy ? "Checking…" : "Check PR links and merges now"}</Button>}
  </section>;
}
