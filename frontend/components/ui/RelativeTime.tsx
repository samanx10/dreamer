"use client";

import { useSyncExternalStore } from "react";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tooltip } from "./Tooltip";

// One shared minute clock for every RelativeTime on the page.
const listeners = new Set<() => void>();
let now = 0;
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 60_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export interface RelativeTimeProps {
  date: string | Date;
  className?: string;
  /** Prefix inside the same text run, e.g. "Deployed". */
  prefix?: string;
}

/** "3m ago", refreshed each minute; the tooltip shows the local time and ISO. */
export function RelativeTime({ date, className, prefix }: RelativeTimeProps) {
  // Re-render on the minute tick; the value itself is read from the clock.
  useSyncExternalStore(subscribe, () => now, () => 0);
  const iso = new Date(date).toISOString();

  return (
    <Tooltip
      content={
        <span className="flex flex-col">
          <span>{formatAbsoluteTime(date)}</span>
          <span className="font-mono text-micro text-text-subtle">{iso}</span>
        </span>
      }
    >
      <time dateTime={iso} suppressHydrationWarning className={cn("whitespace-nowrap tabular", className)}>
        {prefix ? `${prefix} ` : ""}
        {formatRelativeTime(date)}
      </time>
    </Tooltip>
  );
}
