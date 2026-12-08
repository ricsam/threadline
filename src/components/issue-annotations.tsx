import { useEffect, useState } from "react";
import { Braces, Link2, SquareArrowOutUpRight } from "lucide-react";
import { annotationValueText, type IssueAnnotation, type IssueBadge } from "../../shared/annotations";
import { api, ApiError } from "../lib/api";
import { httpUrl } from "../plugins/r5d";
import { DropdownMenu, DropdownMenuContent } from "./ui/dropdown-menu";
import "./issue-annotations.css";

/**
 * What tools attach to issues through the API, CLI and MCP (shared/annotations.ts):
 * badges wherever plugin badges show, and links, buttons and metadata in issue
 * details. Read-only here: tools manage them. Only http(s) URLs become links.
 */
const TONES = ["neutral", "info", "success", "warning", "danger"];
const toneClass = (tone: string) => `tone-${TONES.includes(tone) ? tone : "neutral"}`;
/** Badges a compact place (board card, table row, canvas card) shows; more become a +N menu. */
export const COMPACT_BADGE_LIMIT = 3;
const stop = (event: { stopPropagation(): void }) => event.stopPropagation();
const key = (item: { source: string; key: string }) => `${item.source}/${item.key}`;
const headline = (badge: IssueBadge) => `${badge.label}${badge.status ? ` · ${badge.status}` : ""}`;
/** A tooltip: the description, and the tool it is from. */
const tooltip = (item: { description: string | null; source: string }, heading?: string) =>
  [heading, item.description, `From ${item.source}`].filter(Boolean).join("\n");

function BadgeContent({ badge, compact }: { badge: IssueBadge; compact: boolean }) {
  return <>
    <span className="annotation-dot" aria-hidden="true" />
    <span className="annotation-badge-label">{badge.label}</span>
    {!compact && badge.description && <span className="annotation-badge-description"><span className="sr-only">, </span>{badge.description}</span>}
    {badge.status && <>
      {compact && <span className="annotation-badge-separator" aria-hidden="true">·</span>}
      <span className="sr-only">: </span>
      <span className="annotation-badge-status">{badge.status}</span>
    </>}
  </>;
}

/** One badge: a pill (compact) or a row with its description (issue details). A badge
 * with a URL opens it in a new tab without opening the card or row underneath. */
export function AnnotationBadge({ badge, compact }: { badge: IssueBadge; compact: boolean }) {
  const url = badge.url ? httpUrl(badge.url) : null;
  const className = `external-link annotation-badge ${toneClass(badge.tone)}${compact ? "" : " annotation-badge-detailed"}`;
  const title = tooltip(badge, headline(badge));
  return url
    ? <a className={className} href={url} target="_blank" rel="noopener noreferrer" onClick={stop} title={title}><BadgeContent badge={badge} compact={compact} /></a>
    : <span className={className} title={title}><BadgeContent badge={badge} compact={compact} /></span>;
}

/** The badges a compact place has no room for, as one +N badge that opens a menu of them. */
function MoreBadges({ badges }: { badges: readonly IssueBadge[] }) {
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button type="button" className="external-link annotation-badge annotation-badge-more" title={badges.map(headline).join("\n")}
        aria-label={`${badges.length} more badges: ${badges.map(headline).join(", ")}`} onPointerDown={stop} onClick={stop}>+{badges.length}</button>
    </DropdownMenu.Trigger>
    <DropdownMenuContent className="annotation-badge-menu" align="start" aria-label="More badges"
      onClick={stop} onKeyDown={stop} onEscapeKeyDown={stop}>
      <DropdownMenu.Label className="dropdown-menu-label">{badges.length} more badges</DropdownMenu.Label>
      {badges.map((badge) => {
        const url = badge.url ? httpUrl(badge.url) : null;
        const content = <>
          <span className={`annotation-dot ${toneClass(badge.tone)}`} aria-hidden="true" />
          <span className="annotation-menu-text">
            <span className="annotation-menu-label">{badge.label}</span>
            {badge.description && <small>{badge.description}</small>}
            <small>From {badge.source}</small>
          </span>
          {badge.status && <span className={`annotation-menu-status ${toneClass(badge.tone)}`}>{badge.status}</span>}
        </>;
        return url
          ? <DropdownMenu.Item key={key(badge)} asChild className="dropdown-menu-item annotation-menu-item"><a href={url} target="_blank" rel="noopener noreferrer">{content}</a></DropdownMenu.Item>
          : <DropdownMenu.Item key={key(badge)} className="dropdown-menu-item annotation-menu-item">{content}</DropdownMenu.Item>;
      })}
    </DropdownMenuContent>
  </DropdownMenu.Root>;
}

/**
 * An issue's badges after its plugin badges. Compact places show up to three, or two
 * and a +N menu of the rest; issue details list them all as rows. `menus={false}`
 * (read-only previews) shows every badge as a pill.
 */
export function AnnotationBadges({ badges, compact, menus = true }: { badges: readonly IssueBadge[]; compact: boolean; menus?: boolean }) {
  if (!badges.length) return null;
  const overflow = compact && menus && badges.length > COMPACT_BADGE_LIMIT;
  const shown = overflow ? badges.slice(0, COMPACT_BADGE_LIMIT - 1) : badges;
  return <div className={`annotation-badges${compact ? " annotation-badges-compact" : ""}`}>
    {shown.map((badge) => <AnnotationBadge key={key(badge)} badge={badge} compact={compact} />)}
    {overflow && <MoreBadges badges={badges.slice(COMPACT_BADGE_LIMIT - 1)} />}
  </div>;
}

export const ANNOTATIONS_REFRESH_MS = 10_000;
/** An issue's annotations while its details are shown: read once, then every 10
 * seconds, and not while the page is hidden. */
export function useIssueAnnotations(issueId: string): IssueAnnotation[] {
  const [state, setState] = useState<{ id: string; annotations: IssueAnnotation[] }>({ id: issueId, annotations: [] });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let loading = false, stopped = false;
    const load = async () => {
      timer = undefined;
      // visibilitychange resumes a hidden page.
      if (stopped || loading || document.visibilityState === "hidden") return;
      loading = true;
      controller = new AbortController();
      try {
        const { annotations } = await api<{ annotations: IssueAnnotation[] }>(`/api/issues/${issueId}/annotations`, { signal: controller.signal });
        if (!stopped) setState({ id: issueId, annotations });
      } catch (error) {
        if (stopped || error instanceof DOMException && error.name === "AbortError") return;
        // An issue that can no longer be read shows none; a failed refresh keeps the last answer.
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) setState({ id: issueId, annotations: [] });
      } finally {
        loading = false;
      }
      if (!stopped) timer = setTimeout(() => void load(), ANNOTATIONS_REFRESH_MS);
    };
    const resume = () => { if (document.visibilityState === "visible" && timer === undefined) void load(); };
    document.addEventListener("visibilitychange", resume);
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", resume);
    };
  }, [issueId]);
  return state.id === issueId ? state.annotations : [];
}

/** Buttons tools attach, next to the plugin actions. They only open their URL in a new tab. */
export function AnnotationButtons({ annotations }: { annotations: readonly IssueAnnotation[] }) {
  const buttons = annotations.filter((item) => item.kind === "button" && httpUrl(item.url));
  if (!buttons.length) return null;
  return <div className="annotation-buttons">
    {buttons.map((button) => <a key={key(button)} className={`btn btn-ghost annotation-button ${toneClass(button.tone)}`} href={httpUrl(button.url)!}
      target="_blank" rel="noopener noreferrer" title={tooltip(button)}>
      <SquareArrowOutUpRight size={13} strokeWidth={1.85} aria-hidden="true" />{button.label}
    </a>)}
  </div>;
}

/** Links tools attach: label, description and the site they lead to. */
export function AnnotationLinks({ annotations }: { annotations: readonly IssueAnnotation[] }) {
  const links = annotations.filter((item) => item.kind === "link" && httpUrl(item.url));
  if (!links.length) return null;
  return <ul className="annotation-links" aria-label="Links from tools">
    {links.map((link) => {
      const url = httpUrl(link.url)!;
      return <li key={key(link)}>
        <a className="external-link annotation-link" href={url} target="_blank" rel="noopener noreferrer" title={tooltip(link, url)}>
          <Link2 size={13} strokeWidth={1.85} aria-hidden="true" />
          <span className="annotation-link-text">
            <span className="annotation-link-label">{link.label}</span>
            {link.description && <span className="annotation-link-description">{link.description}</span>}
          </span>
          <span className="annotation-link-host">{new URL(url).host}</span>
        </a>
      </li>;
    })}
  </ul>;
}

/** Metadata tools attach, collapsed and grouped by source: strings as text, other values as compact JSON. */
export function AnnotationMetadata({ annotations }: { annotations: readonly IssueAnnotation[] }) {
  const entries = annotations.filter((item) => item.kind === "metadata");
  if (!entries.length) return null;
  const sources = new Map<string, IssueAnnotation[]>();
  for (const entry of entries) sources.set(entry.source, [...(sources.get(entry.source) ?? []), entry]);
  return <details className="annotation-metadata">
    <summary><Braces size={13} strokeWidth={1.85} aria-hidden="true" />Metadata <span className="count">{entries.length}</span></summary>
    {[...sources].map(([source, items]) => <section key={source} className="annotation-metadata-source" aria-label={`Metadata from ${source}`}>
      <h3>{source}</h3>
      <dl>
        {items.map((item) => <div key={item.key} className="annotation-metadata-entry">
          <dt title={item.label === item.key ? undefined : item.key}>{item.label}</dt>
          <dd>
            {typeof item.value === "string"
              ? <span className="annotation-metadata-text">{item.value}</span>
              : <code className="annotation-metadata-json">{annotationValueText(item.value)}</code>}
            {item.description && <small>{item.description}</small>}
          </dd>
        </div>)}
      </dl>
    </section>)}
  </details>;
}
