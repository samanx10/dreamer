"use client";

import { Bell, Check, CheckCircle2, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Mascot } from "@/components/mascot/Mascot";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Popover } from "@/components/ui/Popover";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { focusRingInset } from "@/components/ui/styles";
import type { AppNotification } from "@/lib/notifications-api";
import { useNotifications } from "@/lib/notifications-context";
import { useMascotName } from "@/lib/mascot/use-mascot-name";
import { cn } from "@/lib/utils";

function titleOf(notification: AppNotification): string {
  return notification.event === "deployment.failed"
    ? `${notification.project.name} failed to deploy`
    : `${notification.project.name} is live`;
}

/** The top bar's bell: how many are unread, the list, and a way to clear it. */
export function NotificationBell() {
  const { notifications, unreadCount, error, hasMore, refresh, loadMore, markRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    await work();
    setBusy(false);
  }

  let body: React.ReactNode;
  if (error) {
    body = (
      <div role="alert" className="flex flex-col items-center gap-3 px-4 py-8 text-center">
        <p className="text-body text-text-muted">Couldn&apos;t load notifications.</p>
        <Button size="sm" loading={busy} onClick={() => void run(refresh)}>
          Retry
        </Button>
      </div>
    );
  } else if (!notifications) {
    body = (
      <SkeletonGroup label="Loading notifications" className="flex flex-col gap-4 p-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
        ))}
      </SkeletonGroup>
    );
  } else if (notifications.length === 0) {
    body = <EmptyBell />;
  } else {
    body = (
      <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
        <ul aria-label="Notifications" className="divide-y divide-border">
          {notifications.map((notification) => (
            <BellRow
              key={notification.id}
              notification={notification}
              onOpen={() => {
                setOpen(false);
                if (!notification.readAt) markRead({ ids: [notification.id] });
              }}
              onMarkRead={() => markRead({ ids: [notification.id] })}
            />
          ))}
        </ul>
        {hasMore && (
          <div className="border-t border-border p-2">
            <Button variant="ghost" size="sm" className="w-full" loading={busy} onClick={() => void run(loadMore)}>
              Load more
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative shrink-0">
      <Popover
        open={open}
        onOpenChange={setOpen}
        align="end"
        aria-label="Notifications"
        className="w-96 overflow-hidden p-0"
        trigger={
          <IconButton
            icon={Bell}
            label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
            tooltipSide="bottom"
            showTooltip={!open}
          />
        }
      >
      <div className="flex h-11 items-center justify-between gap-2 border-b border-border pr-2 pl-4">
        <h2 className="text-body-strong text-text">Notifications</h2>
        {unreadCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => markRead({ all: true })}>
            Mark all as read
          </Button>
        )}
      </div>
      {body}
      </Popover>
      {unreadCount > 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-bg bg-accent px-1 text-micro leading-none text-on-accent tabular"
        >
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      )}
    </div>
  );
}

function BellRow({ notification, onOpen, onMarkRead }: { notification: AppNotification; onOpen: () => void; onMarkRead: () => void }) {
  const failed = notification.event === "deployment.failed";
  const unread = !notification.readAt;
  const { project, deployment } = notification;
  const Icon = failed ? XCircle : CheckCircle2;

  return (
    <li className="relative flex transition-colors duration-instant hover:bg-surface-hover">
      <Link
        href={`/project/${project.id}/deployments/${deployment.id}`}
        onClick={onOpen}
        className={cn("flex min-w-0 flex-1 gap-3 py-3 pr-12 pl-4", focusRingInset)}
      >
        <Icon
          width={16}
          height={16}
          strokeWidth={1.75}
          aria-hidden
          className={cn("mt-0.5 shrink-0", failed ? "text-danger" : "text-success")}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("truncate", unread ? "text-body-strong text-text" : "text-body text-text-muted")}>
            {titleOf(notification)}
            {unread && <span className="sr-only"> (unread)</span>}
          </span>
          {notification.summary && <span className="line-clamp-2 text-caption text-text-muted">{notification.summary}</span>}
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-text-subtle">
            <span className="truncate">{deployment.commitMessage ?? deployment.branch}</span>
            <span aria-hidden>·</span>
            <RelativeTime date={notification.createdAt} />
          </span>
        </span>
      </Link>
      {unread && (
        <span className="group absolute top-2 right-2 inline-flex size-7 items-center justify-center">
          {/* The dot gives way to the button on hover or focus, so the row stays quiet. */}
          <span
            aria-hidden
            className="pointer-events-none absolute z-10 size-2 rounded-full bg-accent transition-opacity duration-instant group-focus-within:opacity-0 group-hover:opacity-0"
          />
          <IconButton
            icon={Check}
            label={`Mark as read: ${titleOf(notification)}`}
            size="sm"
            showTooltip={false}
            className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
            onClick={onMarkRead}
          />
        </span>
      )}
    </li>
  );
}

function EmptyBell() {
  const name = useMascotName();
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
      <Mascot frozen size={40} expression="somnolent" paper="var(--color-surface-raised)" className="text-text-subtle" />
      <p className="text-body-strong text-text">Nothing new</p>
      <p className="text-body text-text-muted">{name} tells you here when a deployment goes live or fails.</p>
    </div>
  );
}
