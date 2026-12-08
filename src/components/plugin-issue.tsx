import { memo, useEffect, useState } from "react";
import { Link2, LoaderCircle, SquareArrowOutUpRight } from "lucide-react";
import type { Issue, Comment, Project } from "../../shared/types";
import type { ExternalLink } from "../../shared/plugins";
import type { IssueBadge } from "../../shared/annotations";
import { api, message } from "../lib/api";
import { subscribeExternalLinks } from "../lib/external-links";
import { usePluginConfig, type PluginConfig } from "../lib/plugin-config";
import { useWorkspace } from "../lib/workspace";
import { browserPlugins } from "../plugins/registry";
import { httpUrl, r5dService, type IssueActionContext } from "../plugins/r5d";
import { Button, ErrorNotice } from "./ui/primitives";
import { R5dActivity, R5dLinkWork } from "./r5d-work";
import { PullRequestLinks } from "./pull-request-links";
import { AnnotationBadges } from "./issue-annotations";
import { isPullRequestLink, pullRequests } from "../lib/pull-request-links";
import "./plugins.css";

export const ExternalLinks = memo(function ExternalLinks({ issue, compact = false, onLinksChange }: { issue: Issue; compact?: boolean; onLinksChange?: (id: string, links: readonly ExternalLink[] | null) => void }) {
  const [links, setLinks] = useState<ExternalLink[]>(issue.externalLinks || []);
  // Badges tools attach (annotations) follow the plugin badges, refreshed with them.
  const [badges, setBadges] = useState<IssueBadge[]>(issue.badges || []);
  useEffect(() => {
    setLinks(issue.externalLinks || []);
    setBadges(issue.badges || []);
    // Refreshed with every other issue on the page (see lib/external-links).
    return subscribeExternalLinks(issue.id, (next, nextBadges) => { setLinks(next); setBadges(nextBadges); });
  }, [issue.id, issue.externalLinks, issue.badges]);
  useEffect(() => {
    onLinksChange?.(issue.id, links);
    return () => onLinksChange?.(issue.id, null);
  }, [issue.id, links, onLinksChange]);
  const safe = links.filter((link) => httpUrl(link.url));
  if (!safe.length && !badges.length) return null;
  // Session badges first, then the pull requests: each with its number, or one menu badge when there are many.
  return <div className={`external-links${compact ? " external-links-compact" : ""}`} aria-label="External links">
    {safe.filter((link) => !isPullRequestLink(link)).map((link) => link.pluginId === "r5d" && link.r5d ? <R5dActivity key={`${link.pluginId}:${link.externalId}`} link={link} compact={compact} /> : <a key={`${link.pluginId}:${link.externalId}`} className={`external-link tone-${["neutral", "info", "success", "warning", "danger"].includes(link.tone) ? link.tone : "neutral"}`}
      href={httpUrl(link.url)!} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()} title={link.title}>
      {compact ? (link.status || link.title) : <>{link.title}{link.status && <span> · {link.status}</span>}</>}
    </a>)}
    <PullRequestLinks pulls={pullRequests(safe)} compact={compact} />
    <AnnotationBadges badges={badges} compact={compact} />
  </div>;
});

/** The plugin actions of the workspace's enabled plugins, such as Implement with Octomerge,
 * labeled for this workspace's settings. */
function issueActions(config: PluginConfig) {
  return config.plugins.flatMap((settings) => (browserPlugins.find((plugin) => plugin.id === settings.id)?.actions || [])
    .map((action) => ({ ...action, label: action.label(settings), key: `${settings.id}:${action.id}`, settings })));
}

/** The r5d service of the workspace, when its r5d plugin is enabled: what it calls it and where its team's pages are. */
function r5dServiceOf(config: PluginConfig) {
  const settings = config.plugins.find((plugin) => plugin.id === "r5d");
  return settings ? r5dService(settings) : null;
}

type PreparedAction = { id: string; url?: string; error?: string };
function prepareIssueActions(config: PluginConfig, context: IssueActionContext): Promise<PreparedAction[]> {
  return Promise.all(issueActions(config).map(async (action) => {
    try { return { id: action.key, url: await action.prepare(action.settings, context) }; }
    catch (error) { return { id: action.key, error: message(error) }; }
  }));
}

/** Where issue details show plugin actions: issues you may edit, in active projects. Drafts included. */
export function mayUsePluginActions(issue: Issue, projects: Project[]) {
  return issue.access === "full" && !projects.find((project) => project.id === issue.projectId)?.archivedAt;
}

/** Whether the workspace's enabled plugins offer any issue action. */
export function hasPluginIssueActions(config: PluginConfig | null): config is PluginConfig {
  return !!config && (config.plugins.some((plugin) => plugin.id === "r5d") || issueActions(config).length > 0);
}

export function PluginIssueActions({ issue, comments }: { issue: Issue; comments: Comment[] }) {
  const { users } = useWorkspace();
  const config = usePluginConfig();
  // Includes saved data only. Changing the key invalidates an older prepared URL
  // immediately, before effects run, so no click can launch a stale snapshot.
  const key = JSON.stringify({ config, issue, comments, users });
  const [prepared, setPrepared] = useState<{ key: string; actions: PreparedAction[] }>({ key: "", actions: [] });
  useEffect(() => {
    let active = true;
    if (!config) return;
    void prepareIssueActions(config, { issue, comments, users, baseUrl: config.baseUrl })
      .then((actions) => { if (active) setPrepared({ key, actions }); });
    return () => { active = false; };
  }, [key]);
  if (!config) return null;
  const r5d = r5dServiceOf(config);
  return <div className="plugin-issue-actions">
    {issue.access === "full" && r5d && <R5dLinkWork key={issue.id} issueId={issue.id} service={r5d} />}
    {issueActions(config).map((action) => {
      const ready = prepared.key === key ? prepared.actions.find((item) => item.id === action.key) : undefined;
      return <div key={action.key}>
        <Button type="button" variant="ghost" disabled={!ready?.url} onClick={() => {
          if (ready?.url && httpUrl(ready.url)) window.open(ready.url, "_blank", "noopener,noreferrer");
        }}>{action.label}</Button>
        <ErrorNotice error={ready?.error || ""} />
      </div>;
    })}
  </div>;
}

/**
 * The same actions as menu items, for one board card's issue only, never the
 * board selection: Link Octomerge work… (`onLinkWork` opens its dialog) and each
 * plugin action, such as Implement with Octomerge. Launch links are prepared each
 * time the menu opens, from the saved issue and its comments as the server has
 * them then, and are enabled once ready; a closed menu holds no prepared link.
 */
export function PluginMenuItems({ issue, config, open, close, onLinkWork }: {
  issue: Issue;
  config: PluginConfig;
  open: boolean;
  /** Closes the menu and returns focus to its button. */
  close: () => void;
  onLinkWork: () => void;
}) {
  const { users } = useWorkspace();
  const actions = issueActions(config);
  const key = open && actions.length ? JSON.stringify({ config, users, issueId: issue.id }) : "";
  const [prepared, setPrepared] = useState<{ key: string; actions: PreparedAction[]; error?: string } | null>(null);
  useEffect(() => {
    if (!key) { setPrepared(null); return; }
    const controller = new AbortController();
    void api<{ issue: Issue; comments: Comment[] }>(`/api/issues/${issue.id}`, { signal: controller.signal })
      .then((detail) => prepareIssueActions(config, { issue: detail.issue, comments: detail.comments, users, baseUrl: config.baseUrl }))
      .then((result) => { if (!controller.signal.aborted) setPrepared({ key, actions: result }); })
      .catch((error) => { if (!controller.signal.aborted) setPrepared({ key, actions: [], error: `Could not prepare plugin actions: ${message(error)}` }); });
    return () => controller.abort();
  }, [key]);
  const current = key && prepared?.key === key ? prepared : null;
  const r5d = r5dServiceOf(config);
  return <>
    {r5d && <button type="button" role="menuitem" tabIndex={-1} onClick={() => { close(); onLinkWork(); }}>
      <Link2 size={14} aria-hidden="true" /><span className="board-menu-item-label">Link {r5d.name} work…</span>
    </button>}
    {actions.map((action) => {
      const ready = current?.actions.find((item) => item.id === action.key);
      const url = ready?.url ? httpUrl(ready.url) : null;
      const Icon = action.icon ?? SquareArrowOutUpRight;
      return <button key={action.key} type="button" role="menuitem" tabIndex={-1} aria-disabled={!url}
        onClick={() => { if (!url) return; close(); window.open(url, "_blank", "noopener,noreferrer"); }}>
        <Icon size={14} aria-hidden="true" /><span className="board-menu-item-label">{action.label}</span>
        {!current && open && <><LoaderCircle size={14} className="animate-spin" aria-hidden="true" /><span className="sr-only"> (preparing)</span></>}
      </button>;
    })}
    {current?.error && <span className="board-menu-help board-menu-error">{current.error}</span>}
    {current?.actions.filter((item) => item.error).map((item) => <span key={item.id} className="board-menu-help board-menu-error">
      {actions.find((action) => action.key === item.id)?.label}: {item.error}
    </span>)}
  </>;
}
