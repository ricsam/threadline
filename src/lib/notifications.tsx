import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PROJECT_NOTIFICATIONS_QUERY, type NotificationUpdates } from "../../shared/notifications";
import { api, ApiError } from "./api";

export type MarkNotificationsRead = { ids: string[]; read?: boolean } | { issueId: string } | { all: true };
type ReadResult = { updated: number; unreadCount: number; latestSequence: number };

export interface NotificationsContextValue {
  /** Unread notifications you can still read, across all your workspaces. */
  unreadCount: number;
  /** Changes whenever any of your notifications changed (new activity or read state). */
  revision: number;
  /** False when the server has no notifications API (an older deployment). */
  available: boolean;
  markRead: (input: MarkNotificationsRead) => Promise<void>;
  /** Viewing an issue reads its notifications. Cheap no-op while nothing is unread. */
  markIssueRead: (issueId: string) => void;
}

const NotificationsContext = createContext<NotificationsContextValue>({
  unreadCount: 0, revision: 0, available: false,
  markRead: async () => {}, markIssueRead: () => {},
});
export const useNotifications = () => useContext(NotificationsContext);

/** Remember the last count per account so remounts (workspace switches) do not flash 0. */
const lastUnread = new Map<string, number>();
const LONG_POLL_SECONDS = 25;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
});
function visible(signal: AbortSignal) {
  if (!document.hidden) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      if (document.hidden && !signal.aborted) return;
      document.removeEventListener("visibilitychange", done);
      resolve();
    };
    document.addEventListener("visibilitychange", done);
    signal.addEventListener("abort", done, { once: true });
  });
}

/**
 * Keeps the unread count live with a long-poll while this tab is visible. Hidden
 * tabs pause (browsers limit concurrent connections) and catch up from their
 * cursor when shown again, so no change is missed.
 */
export function NotificationsProvider({ userId, onProjectAccessChange, children }: {
  userId: string;
  /** A notification about project access arrived or changed: roles and requests may have changed. */
  onProjectAccessChange?: () => void;
  children: ReactNode;
}) {
  const [unreadCount, setUnreadCount] = useState(() => lastUnread.get(userId) ?? 0);
  const [revision, setRevision] = useState(0);
  const [available, setAvailable] = useState(true);
  const unread = useRef(unreadCount);
  const projectAccessChanged = useRef(onProjectAccessChange);
  projectAccessChanged.current = onProjectAccessChange;
  const applyCount = useCallback((count: number) => {
    unread.current = count;
    lastUnread.set(userId, count);
    setUnreadCount(count);
  }, [userId]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let cursor: number | null = null;
    let failures = 0;
    void (async () => {
      while (!signal.aborted) {
        await visible(signal);
        if (signal.aborted) return;
        try {
          const query: string = cursor === null ? `?${PROJECT_NOTIFICATIONS_QUERY}` : `?after=${cursor}&wait=${LONG_POLL_SECONDS}&${PROJECT_NOTIFICATIONS_QUERY}`;
          const result: NotificationUpdates = await api<NotificationUpdates>(`/api/notifications/updates${query}`, { signal });
          failures = 0;
          applyCount(result.unreadCount);
          if (cursor !== null && result.notifications.length) setRevision((value) => value + 1);
          if (cursor !== null && result.notifications.some((item) => !item.issue)) projectAccessChanged.current?.();
          cursor = result.hasMore && result.notifications.length ? result.notifications.at(-1)!.sequence : result.latestSequence;
        } catch (error) {
          if (signal.aborted) return;
          // An older server without notifications: stay quiet instead of retrying forever.
          if (error instanceof ApiError && error.status === 404) { setAvailable(false); return; }
          failures++;
          await sleep(Math.min(60_000, 1000 * 2 ** Math.min(failures, 6)), signal);
        }
      }
    })();
    return () => controller.abort();
  }, [applyCount]);
  const markRead = useCallback(async (input: MarkNotificationsRead) => {
    const result = await api<ReadResult>(`/api/notifications/read?${PROJECT_NOTIFICATIONS_QUERY}`, { method: "POST", body: JSON.stringify(input) });
    applyCount(result.unreadCount);
    if (result.updated) setRevision((value) => value + 1);
  }, [applyCount]);
  const markIssueRead = useCallback((issueId: string) => {
    if (!unread.current) return;
    void markRead({ issueId }).catch(() => { /* The badge stays until the next update. */ });
  }, [markRead]);
  const value = useMemo(() => ({ unreadCount, revision, available, markRead, markIssueRead }),
    [unreadCount, revision, available, markRead, markIssueRead]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
