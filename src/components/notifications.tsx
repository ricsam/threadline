import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import * as Popover from "@radix-ui/react-popover";
import { Bell, BellDot, Check, CheckCheck, CircleDot, LoaderCircle } from "lucide-react";
import { PROJECT_NOTIFICATIONS_QUERY, type NotificationPage, type UserNotification } from "../../shared/notifications";
import { api, message } from "../lib/api";
import { useNotifications } from "../lib/notifications";
import { decideAccessRequest } from "./project-roles";
import { Avatar } from "./ui/avatar";
import { Tooltip } from "./ui/tooltip";
import "./notifications.css";

type Filter = "all" | "unread";

/** "just now", "5m", "3h", "2d", then a short date; the exact time is in the tooltip. */
export function notificationAge(at: string, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)}d`;
  const date = new Date(at);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}

function NotificationItem({ item, workspaceSlug, onOpen, onToggle, onDecide, deciding }: {
  item: UserNotification;
  workspaceSlug: string | null;
  onOpen: (item: UserNotification) => void;
  onToggle: (item: UserNotification) => void;
  onDecide: (item: UserNotification, decision: "approve" | "decline") => void;
  deciding: boolean;
}) {
  const unread = item.readAt === null;
  const actor = item.actor?.name ?? "Someone";
  const subject = item.issue
    ? { path: item.issue.path, title: item.issue.title, workspaceSlug: item.issue.workspaceSlug, workspaceName: item.issue.workspaceName, place: item.issue.projectName ?? "No project" }
    // Requests are decided in project settings; answers and new roles open the project.
    : { path: item.kind === "access_requested" ? `${item.project.path}/settings` : item.project.path, title: item.project.name,
      workspaceSlug: item.project.workspaceSlug, workspaceName: item.project.workspaceName, place: "Project access" };
  const context = [subject.workspaceSlug !== workspaceSlug ? subject.workspaceName : null, subject.place].filter(Boolean).join(" · ");
  const decidable = !item.issue && item.request?.canDecide;
  return <li className={`notifications-item${unread ? " is-unread" : ""}`}>
    <Link to={subject.path} className="notifications-item-link" onClick={() => onOpen(item)}>
      <Avatar name={actor} id={item.actor?.id ?? null} className="notifications-avatar" />
      <span className="notifications-item-body">
        <span className="notifications-item-title"><strong>{actor}</strong> {item.action}
          {unread && <span className="sr-only"> (unread)</span>}</span>
        {/* A project notification's headline already names its project. */}
        {item.issue && <span className="notifications-item-issue">{subject.title}</span>}
        {item.detail && <span className="notifications-item-detail">{item.detail}</span>}
        <span className="notifications-item-meta">
          <time dateTime={item.updatedAt} title={new Date(item.updatedAt).toLocaleString()}>{notificationAge(item.updatedAt)}</time>
          <span className="notifications-item-context">{context}</span>
        </span>
      </span>
    </Link>
    {decidable && <div className="notifications-item-actions" role="group" aria-label={`Answer ${actor}'s request`}>
      <button type="button" className="btn btn-secondary" disabled={deciding} onClick={() => onDecide(item, "decline")}>Decline</button>
      <button type="button" className="btn btn-primary" disabled={deciding} onClick={() => onDecide(item, "approve")}>Approve</button>
    </div>}
    <Tooltip content={unread ? "Mark as read" : "Mark as unread"}>
      <button type="button" className="icon-button notifications-item-toggle" onClick={() => onToggle(item)}
        aria-label={`${unread ? "Mark as read" : "Mark as unread"}: ${actor} ${item.action}`}>
        {unread ? <Check size={15} aria-hidden="true" /> : <CircleDot size={15} aria-hidden="true" />}
      </button>
    </Tooltip>
    {unread && <span className="notifications-item-dot" aria-hidden="true" />}
  </li>;
}

/**
 * Your notifications across workspaces, newest activity first. Used in the bell's
 * popover and on the full Notifications page; both refresh on live updates.
 */
export function NotificationList({ variant, workspaceSlug, onNavigate }: {
  variant: "popover" | "page";
  workspaceSlug: string | null;
  onNavigate?: () => void;
}) {
  const { unreadCount, revision, markRead } = useNotifications();
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<UserNotification[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  // The filter whose first page is shown; a different one means "loading".
  const [shown, setShown] = useState<Filter | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [deciding, setDeciding] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const pageSize = variant === "popover" ? 15 : 30;
  const loading = shown !== filter;
  const loaded = useRef({ filter: null as Filter | null, count: 0 });
  loaded.current = { filter: shown, count: items.length };
  useEffect(() => {
    const controller = new AbortController();
    // Live refreshes keep everything already shown (up to the API's page limit).
    const limit = loaded.current.filter === filter ? Math.min(50, Math.max(pageSize, loaded.current.count)) : pageSize;
    void api<NotificationPage>(`/api/notifications?filter=${filter}&limit=${limit}&${PROJECT_NOTIFICATIONS_QUERY}`, { signal: controller.signal }).then((page) => {
      setItems(page.notifications);
      setNextBefore(page.nextBefore);
      setShown(filter);
      setError("");
    }).catch((cause) => { if (!controller.signal.aborted) { setError(message(cause)); setShown(filter); } });
    return () => controller.abort();
  }, [filter, pageSize, revision, reload]);
  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    try {
      const page = await api<NotificationPage>(`/api/notifications?filter=${filter}&limit=${pageSize}&before=${encodeURIComponent(nextBefore)}&${PROJECT_NOTIFICATIONS_QUERY}`);
      setItems((current) => [...current, ...page.notifications.filter((item) => !current.some((existing) => existing.id === item.id))]);
      setNextBefore(page.nextBefore);
    } catch (cause) { setError(message(cause)); }
    finally { setLoadingMore(false); }
  }
  function update(ids: string[], read: boolean) {
    const time = new Date().toISOString();
    setItems((current) => current.flatMap((item) => !ids.includes(item.id) ? [item]
      : filter === "unread" && read ? [] : [{ ...item, readAt: read ? item.readAt ?? time : null }]));
  }
  const open = (item: UserNotification) => {
    if (item.readAt === null) { update([item.id], true); void markRead({ ids: [item.id] }).catch((cause) => setError(message(cause))); }
    onNavigate?.();
  };
  const toggle = (item: UserNotification) => {
    const read = item.readAt === null;
    update([item.id], read);
    void markRead({ ids: [item.id], read }).catch((cause) => setError(message(cause)));
  };
  const markAll = () => {
    update(items.map((item) => item.id), true);
    void markRead({ all: true }).catch((cause) => setError(message(cause)));
  };
  async function decide(item: UserNotification, decision: "approve" | "decline") {
    if (item.issue || !item.request || deciding) return;
    setDeciding(item.id); setError("");
    try {
      // The decision's notifications refresh the list and, through the live
      // updates, this workspace's projects.
      await decideAccessRequest(item.project, item.request.id, decision);
    } catch (cause) { setError(message(cause)); }
    finally { setDeciding(null); setReload((value) => value + 1); }
  }
  const heading = variant === "popover" ? <h2 id="notifications-heading">Notifications</h2> : null;
  return <section className={`notifications-list is-${variant}`} aria-labelledby={heading ? "notifications-heading" : undefined} aria-label={heading ? undefined : "Notifications"}>
    <div className="notifications-toolbar">
      {heading}
      <div className="notifications-filter" role="group" aria-label="Show">
        {(["all", "unread"] as const).map((value) => <button key={value} type="button" aria-pressed={filter === value}
          onClick={() => setFilter(value)}>{value === "all" ? "All" : `Unread${unreadCount ? ` (${unreadCount > 99 ? "99+" : unreadCount})` : ""}`}</button>)}
      </div>
      <Tooltip content="Mark all as read">
        <button type="button" className={`${variant === "page" ? "btn btn-ghost" : "icon-button"} notifications-mark-all`} onClick={markAll} disabled={!unreadCount}
          aria-label="Mark all as read"><CheckCheck size={16} aria-hidden="true" />{variant === "page" && <span>Mark all as read</span>}</button>
      </Tooltip>
    </div>
    {error && <p className="notifications-error" role="alert">{error}</p>}
    {loading ? <p className="notifications-empty" role="status"><LoaderCircle className="animate-spin" size={16} aria-hidden="true" /> Loading notifications…</p>
      : !items.length ? <div className="notifications-empty">
        <Bell size={22} aria-hidden="true" />
        <p>{filter === "unread" ? "You're all caught up." : "No notifications yet."}</p>
        <small>You get notified when someone mentions you, when issues you are mentioned in change or get comments, and about edit access to projects.</small>
      </div>
      : <ul className="notifications-items">{items.map((item) =>
        <NotificationItem key={item.id} item={item} workspaceSlug={workspaceSlug} onOpen={open} onToggle={toggle}
          onDecide={(target, decision) => void decide(target, decision)} deciding={deciding !== null} />)}</ul>}
    {(nextBefore || variant === "popover") && <div className="notifications-footer">
      {nextBefore && variant === "page" && <button type="button" className="btn btn-secondary" onClick={() => void loadMore()} disabled={loadingMore}>
        {loadingMore ? "Loading…" : "Load older notifications"}</button>}
      {variant === "popover" && <Link to="/notifications" className="notifications-view-all" onClick={() => onNavigate?.()}>View all notifications</Link>}
    </div>}
  </section>;
}

/**
 * "Notifications" in the navigation, with a bell and the unread count. On wide
 * screens it opens the inbox in a popover beside the navigation; in the narrow
 * navigation drawer it links to the Notifications page.
 */
export function NotificationsNavItem({ popover, workspaceSlug }: { popover: boolean; workspaceSlug: string | null }) {
  const { unreadCount, available } = useNotifications();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname, popover]);
  if (!available) return null;
  const label = unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications";
  const content = <>
    {unreadCount ? <BellDot size={15} strokeWidth={1.75} aria-hidden="true" /> : <Bell size={15} strokeWidth={1.75} aria-hidden="true" />}
    <span>Notifications</span>
    {unreadCount > 0 && <span className="notifications-count" aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
  </>;
  if (!popover) return <NavLink to="/notifications" className="nav-item notifications-nav-item" aria-label={label}>{content}</NavLink>;
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button type="button" className={`nav-item notifications-nav-item${pathname === "/notifications" ? " active" : ""}`} aria-label={label}>
        {content}
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      {/* Clear the navigation's padding and border so the inbox opens beside it. */}
      <Popover.Content className="notifications-popover" side="right" align="start" sideOffset={24} collisionPadding={8}>
        <NotificationList variant="popover" workspaceSlug={workspaceSlug} onNavigate={() => setOpen(false)} />
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
