"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { reportError } from "./mutation";
import { listNotifications, markNotificationsRead, type AppNotification, type MarkReadTarget } from "./notifications-api";
import { openSocket } from "./socket";

interface NotificationsValue {
  /** Newest first; null until the first load. */
  notifications: AppNotification[] | null;
  unreadCount: number;
  /** The first load failed and there is nothing to show. */
  error: unknown;
  hasMore: boolean;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  markRead: (target: MarkReadTarget) => void;
}

const NotificationsContext = createContext<NotificationsValue | null>(null);

type PushedEvent =
  | { kind: "created"; notification: AppNotification }
  | ({ kind: "read"; readAt: string } & MarkReadTarget);

/** Coming back to a tab re-reads the list if the last read is older than this. */
const STALE_MS = 60_000;

function matches(notification: AppNotification, target: MarkReadTarget): boolean {
  if ("ids" in target) return target.ids.includes(notification.id);
  if ("deploymentId" in target) return notification.deployment.id === target.deploymentId;
  return true;
}

/**
 * The signed-in user's notifications, for the bell and for Oppy. REST is the
 * source; the socket (the API puts it in the user's own room) keeps it live,
 * and any reconnect reads the list again, so a missed push heals itself.
 *
 * Opening a deployment marks its notifications read: you've seen the news.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<AppNotification[] | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const pathname = usePathname();

  const itemsRef = useRef<AppNotification[]>([]);
  const loadedAt = useRef(0);
  /** Only the newest read may write: a slow older answer must not undo a later one. */
  const version = useRef(0);

  const commit = useCallback((next: AppNotification[]) => {
    itemsRef.current = next;
    setNotifications(next);
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++version.current;
    try {
      const page = await listNotifications();
      if (mine !== version.current) return;
      loadedAt.current = Date.now();
      commit(page.notifications);
      setUnreadCount(page.unreadCount);
      setCursor(page.nextCursor);
      setError(null);
    } catch (err) {
      // With a list on screen, a failed background read changes nothing.
      if (mine === version.current) setError(err);
    }
  }, [commit]);

  const loadMore = useCallback(async () => {
    if (!cursor) return;
    const mine = version.current;
    try {
      const page = await listNotifications(cursor);
      if (mine !== version.current) return;
      const known = new Set(itemsRef.current.map((n) => n.id));
      commit([...itemsRef.current, ...page.notifications.filter((n) => !known.has(n.id))]);
      setCursor(page.nextCursor);
    } catch (err) {
      reportError("Couldn't load more notifications", err);
    }
  }, [cursor, commit]);

  /** Applies a read to what's loaded; returns how many entries it changed. */
  const applyRead = useCallback(
    (target: MarkReadTarget, readAt: string): number => {
      let changed = 0;
      const next = itemsRef.current.map((n) => {
        if (n.readAt || !matches(n, target)) return n;
        changed++;
        return { ...n, readAt };
      });
      if (changed > 0) {
        commit(next);
        setUnreadCount((count) => Math.max(0, count - changed));
      }
      if ("all" in target) setUnreadCount(0);
      return changed;
    },
    [commit],
  );

  const markRead = useCallback(
    (target: MarkReadTarget) => {
      version.current++; // an older list read in flight would bring the dots back
      applyRead(target, new Date().toISOString());
      markNotificationsRead(target)
        .then((result) => setUnreadCount(result.unreadCount))
        .catch((err) => {
          reportError("Couldn't mark as read", err);
          void refresh();
        });
    },
    [applyRead, refresh],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read; state is set after the request
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - loadedAt.current > STALE_MS) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  useEffect(() => {
    const { socket, close } = openSocket();
    let connectedBefore = false;

    socket.on("connect", () => {
      if (connectedBefore) void refresh();
      connectedBefore = true;
    });
    socket.on("notification", (event: PushedEvent) => {
      if (event.kind === "read") {
        applyRead(event, event.readAt);
        return;
      }
      if (itemsRef.current.some((n) => n.id === event.notification.id)) return;
      commit([event.notification, ...itemsRef.current]);
      setUnreadCount((count) => count + 1);
    });

    return close;
  }, [applyRead, commit, refresh]);

  // Seen on its own page, whether you came from the bell or were already there.
  useEffect(() => {
    const seen = notifications?.find((n) => !n.readAt && pathname.includes(n.deployment.id));
    if (!seen) return;
    const read = () => {
      if (document.visibilityState === "visible") markRead({ deploymentId: seen.deployment.id });
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [notifications, pathname, markRead]);

  const value = useMemo(
    () => ({ notifications, unreadCount, error: notifications ? null : error, hasMore: cursor !== null, refresh, loadMore, markRead }),
    [notifications, unreadCount, error, cursor, refresh, loadMore, markRead],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider");
  return value;
}
