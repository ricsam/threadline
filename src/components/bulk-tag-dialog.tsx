import { useId, useRef, useState, type FormEvent } from "react";
import type { Issue, User } from "../../shared/types";
import { MENTION_PREFIX_MAX_LENGTH, mentionLine, mentionPrefixProblem } from "../../shared/mentions";
import { api, message } from "../lib/api";
import { Markdown } from "./markdown";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import "./bulk-tag-dialog.css";

export function BulkTagDialog({ slug, issueIds, users, onSaved, onClose }: {
  slug?: string;
  issueIds: string[];
  users: User[];
  onSaved: (issues: Issue[]) => void;
  onClose: () => void;
}) {
  // Insertion order is the order the mentions take on the added line.
  const [selected, setSelected] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const [prefix, setPrefix] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const prefixHelpId = useId();
  const prefixErrorId = useId();
  const matches = users.filter((user) => `${user.name} ${user.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  const chosen = [...selected].flatMap((id) => users.filter((user) => user.id === id));
  const text = prefix.trim();
  const validation = mentionPrefixProblem(text, chosen);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || validation || !chosen.length || !issueIds.length) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ issues: Issue[] }>(slug ? `/api/projects/${encodeURIComponent(slug)}/issues/tag` : "/api/issues/tagged-users", {
        method: "POST",
        body: JSON.stringify({ issueIds: [...new Set(issueIds)], userIds: chosen.map((user) => user.id), ...(text ? { prefix: text } : {}) }),
      });
      onSaved(result.issues);
      onClose();
    } catch (cause) {
      setError(message(cause));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal title="Tag teammates" description={`Add @mentions to ${issueIds.length} selected issue${issueIds.length === 1 ? "" : "s"}.`} open
      onOpenChange={(open) => !open && !submitting.current && onClose()}>
      <form className="form-stack" onSubmit={save} aria-busy={busy}>
        <p className="muted">{text
          ? "Adds the previewed line to each selected issue, even where it already mentions these teammates. Existing text is preserved; issues that already have this exact line are skipped."
          : "Appends mentions without replacing existing text. Existing body mentions are not duplicated."} If Markdown blocks prevent appending, {text ? "the line is" : "mentions are"} inserted near the top instead.</p>
        <fieldset disabled={busy} className="bulk-tag-fields">
          <label>Search teammates
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email…" />
          </label>
          <div className="bulk-tag-options">
            {matches.map((user) => <label className="bulk-tag-option" key={user.id}>
              <input type="checkbox" checked={selected.has(user.id)} onChange={(event) => {
                const checked = event.target.checked;
                setSelected((current) => {
                  const next = new Set(current);
                  if (checked) next.add(user.id); else next.delete(user.id);
                  return next;
                });
              }} />
              <span><strong>{user.name}</strong><small className="muted">{user.email}</small></span>
            </label>)}
            {!matches.length && <p className="muted">No matching teammates.</p>}
          </div>
          <label>Text before the mentions (optional)
            <input value={prefix} onChange={(event) => setPrefix(event.target.value)} placeholder="Implemented by:"
              maxLength={MENTION_PREFIX_MAX_LENGTH} aria-describedby={validation ? `${prefixHelpId} ${prefixErrorId}` : prefixHelpId} aria-invalid={!!validation} />
          </label>
          <small id={prefixHelpId} className="muted">Mentions follow the text, separated by commas, in the order you choose teammates.</small>
          {validation && <p id={prefixErrorId} className="bulk-mention-error" role="alert">{validation}</p>}
        </fieldset>
        <section className="bulk-mention-preview" aria-label="Preview of the added line">
          <strong>Preview</strong>
          {!chosen.length ? <p className="muted">Choose teammates to preview the line added to {issueIds.length === 1 ? "the issue" : "each issue"}.</p>
            : validation ? <p className="muted">Change the text before the mentions to see the line.</p>
            : <>
              <div className="bulk-mention-preview-line"><Markdown mentionUsers={users}>{mentionLine(chosen, text)}</Markdown></div>
              {!text && chosen.length > 1 && <small className="muted">An issue that already mentions some of these teammates gets only the others.</small>}
            </>}
        </section>
        <p className="muted" role="status">{chosen.length} teammate{chosen.length === 1 ? "" : "s"} selected</p>
        <ErrorNotice error={error} />
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => !submitting.current && onClose()}>Cancel</Button>
          <Button disabled={busy || !!validation || !chosen.length || !issueIds.length}>{busy ? "Tagging…" : "Add mentions"}</Button>
        </div>
      </form>
    </Modal>
  );
}
