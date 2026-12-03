import { useEffect, useRef, useState } from "react";
import { Bot, ChevronDown, GitBranch, Link2 } from "lucide-react";
import { R5D_DEFAULT_NAME, type ExternalLink, type R5dManualLink } from "../../shared/plugins";
import { api, message } from "../lib/api";
import { httpUrl, r5dTeamUrlExample, type R5dService } from "../plugins/r5d";
import { Button, ErrorNotice, Modal } from "./ui/primitives";
import { DropdownMenu, DropdownMenuContent } from "./ui/dropdown-menu";

export const EXTERNAL_LINKS_CHANGED = "threadline:external-links-changed";
const toneClass = (tone: string) => `tone-${["neutral", "info", "success", "warning", "danger"].includes(tone) ? tone : "neutral"}`;

/** One badge for a branch (every shared session on it) or for a session (it and its sub-sessions),
 * naming the service as the issue's workspace calls it: Octomerge · Running. */
export function R5dActivity({ link, compact }: { link: ExternalLink; compact: boolean }) {
  const sessions = (link.r5d?.sessions ?? []).filter(session => httpUrl(session.url));
  const Icon = link.r5d?.kind === "session" ? Bot : GitBranch;
  const service = link.r5d?.serviceName || R5D_DEFAULT_NAME;
  return <div className={`r5d-activity ${toneClass(link.tone)}`}>
    <a className="external-link r5d-activity-link" href={httpUrl(link.url)!} target="_blank" rel="noopener noreferrer"
      onClick={event => event.stopPropagation()} title={`${link.title}${link.status ? ` · ${link.status}` : ""}`}>
      <Icon size={12} aria-hidden="true" />
      {/* Compact badges keep the status whole; a long service name gives way first. */}
      {compact ? <><span className="r5d-activity-title">{service}</span><span className="r5d-activity-status">· {link.status || "Sessions"}</span></> : <><span className="r5d-activity-title">{link.title}</span>{link.status && <span className="r5d-activity-detail-status">{link.status}</span>}</>}
    </a>
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="r5d-sessions-trigger" aria-label={`Show ${sessions.length} ${service} sessions for ${link.title}`}
          onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
          {sessions.length}<ChevronDown size={12} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenuContent className="r5d-sessions-menu" align="start" aria-label={`${service} sessions for ${link.title}`}
        onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onEscapeKeyDown={event => event.stopPropagation()}>
        <DropdownMenu.Label className="dropdown-menu-label">Shared sessions · {sessions.length}</DropdownMenu.Label>
        {sessions.map(session => <DropdownMenu.Item key={session.id} asChild className="dropdown-menu-item r5d-session-item">
          <a href={httpUrl(session.url)!} target="_blank" rel="noopener noreferrer">
            <span className="r5d-session-title">{session.title}{session.parentSessionId && <small>Sub-session</small>}</span>
            <span className={`r5d-session-status ${toneClass(session.tone)}`}>{session.status}</span>
          </a>
        </DropdownMenu.Item>)}
      </DropdownMenuContent>
    </DropdownMenu.Root>
  </div>;
}

/** The Link work button of issue details and the detail panel: Link Octomerge work. */
export function R5dLinkWork({ issueId, service }: { issueId: string; service: R5dService }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return <>
    <Button ref={button} type="button" variant="ghost" onClick={() => setOpen(true)}><Link2 size={13} strokeWidth={1.85} aria-hidden="true" /> Link {service.name} work</Button>
    <R5dLinkWorkDialog issueId={issueId} service={service} open={open} onOpenChange={setOpen}
      onCloseAutoFocus={(event) => { event.preventDefault(); button.current?.focus({ preventScroll: true }); }} />
  </>;
}

/** Lists, adds and removes an issue's manual r5d links. Opened by the Link work
 * button, or from a board card's menu, which names the issue (`issueNumber`)
 * because the card is hidden behind the dialog. */
export function R5dLinkWorkDialog({ issueId, issueNumber, service, open, onOpenChange, onCloseAutoFocus }: {
  issueId: string;
  issueNumber?: number;
  /** The service the workspace's plugin follows, which the dialog names and its URLs come from. */
  service: R5dService;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes when the dialog closes: a modal without its own trigger returns it nowhere. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [links, setLinks] = useState<R5dManualLink[]>([]);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const path = `/api/issues/${issueId}/r5d-links`;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setNotice("");
    setLinks([]);
    void api<{ links: R5dManualLink[] }>(path, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setLinks(result.links); })
      .catch(error => { if (!controller.signal.aborted) setError(message(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, path]);

  async function save(method: "POST" | "DELETE", target: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ links: R5dManualLink[] }>(path, { method, body: JSON.stringify({ url: target.trim() }) });
      setLinks(result.links);
      if (method === "POST") setUrl("");
      setNotice(method === "POST" ? "Work linked." : "Manual link removed. Automatically linked work is unchanged.");
      window.dispatchEvent(new CustomEvent(EXTERNAL_LINKS_CHANGED, { detail: issueId }));
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  return <Modal title={issueNumber === undefined ? `Link ${service.name} work` : `Link ${service.name} work to !${issueNumber}`} open={open} onOpenChange={value => { if (!busy) onOpenChange(value); }}
    onCloseAutoFocus={onCloseAutoFocus}
    description={`Paste a session or branch URL from the ${service.name} team this workspace's ${service.name} plugin follows. Work must already be shared with that team. Linking does not start a session or change sharing.`}>
    <form className="r5d-link-form" onSubmit={event => { event.preventDefault(); if (!busy && !loading && url.trim()) void save("POST", url); }}>
      <label htmlFor={`r5d-work-url-${issueId}`}>Session or branch URL</label>
      <input id={`r5d-work-url-${issueId}`} type="url" value={url} onChange={event => setUrl(event.target.value)}
        placeholder={r5dTeamUrlExample(service)} required maxLength={4096} disabled={busy || loading} />
      <p className="muted">A session link shows that session and its sub-sessions. A branch link shows every shared session on the branch, including later ones.</p>
      <Button type="submit" disabled={busy || loading || !url.trim()}>{busy ? "Saving…" : "Link work"}</Button>
    </form>
    <ErrorNotice error={error} />
    <p role="status">{loading ? "Loading linked work…" : notice}</p>
    <h3>Manual links</h3>
    {!loading && !links.length && <p className="muted">No manual links. Work launched from this issue is linked automatically.</p>}
    <ul className="r5d-manual-links">
      {links.map(link => <li key={link.url}>
        <div>
          {link.available && httpUrl(link.url) ? <a href={httpUrl(link.url)!} target="_blank" rel="noopener noreferrer">{link.title}</a> : <span>{link.title}</span>}
          <small>{link.kind === "branch" ? "Branch" : "Session"}{!link.available && " · Not currently shared or available"}</small>
          <span className="r5d-manual-url">{link.url}</span>
        </div>
        <Button type="button" variant="ghost" disabled={busy || loading} aria-label={`Remove manual link: ${link.title}`} onClick={() => void save("DELETE", link.url)}>Remove</Button>
      </li>)}
    </ul>
  </Modal>;
}
