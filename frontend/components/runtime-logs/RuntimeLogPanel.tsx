"use client";

import { AlertCircle, AlertTriangle, ArrowDown, Check, Copy, Download, type LucideIcon } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Mascot } from "@/components/mascot/Mascot";
import { useCopy } from "@/components/ui/CopyButton";
import { Tooltip } from "@/components/ui/Tooltip";
import type { RuntimeLogLine } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { formatLogLine } from "@/lib/runtime-logs";
import { cn } from "@/lib/utils";

const LEVELS: Record<RuntimeLogLine["level"], { text: string; icon: LucideIcon | null; row?: string }> = {
  ERROR: { text: "text-log-error", icon: AlertCircle, row: "bg-log-error/10" },
  WARN: { text: "text-log-warn", icon: AlertTriangle, row: "bg-log-warn/5" },
  INFO: { text: "text-log-text", icon: null },
};

const logFocus = "outline-hidden focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-log-info";
const chip =
  "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-chip px-2 text-caption text-log-muted transition-colors duration-instant hover:bg-log-border hover:text-log-text aria-pressed:bg-log-border aria-pressed:text-log-text disabled:pointer-events-none disabled:opacity-60";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export interface RuntimeLogPanelProps {
  lines: RuntimeLogLine[];
  polling: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  /** What the panel says when it has no line to show. */
  emptyText: string;
  /** Base name for the downloaded .txt. */
  fileName: string;
}

/**
 * What the app prints while it runs, on the same dark log-* terminal as the
 * build log.
 */
export function RuntimeLogPanel({ lines, polling, hasOlder, loadingOlder, onLoadOlder, emptyText, fileName }: RuntimeLogPanelProps) {
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [following, setFollowing] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);
  const before = useRef<{ firstId?: string; height: number }>({ height: 0 });
  const { copied, copy } = useCopy();

  const visible = useMemo(() => (problemsOnly ? lines.filter((line) => line.level !== "INFO") : lines), [lines, problemsOnly]);
  const problemCount = useMemo(() => lines.filter((line) => line.level !== "INFO").length, [lines]);

  // Older lines go in above what's being read, so hold the reader's place.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const firstId = visible[0]?.id;
    if (following) box.scrollTop = box.scrollHeight;
    else if (before.current.firstId && before.current.firstId !== firstId) box.scrollTop += box.scrollHeight - before.current.height;
    before.current = { firstId, height: box.scrollHeight };
  }, [visible, following]);

  // A panel that starts out shorter than its box can't be scrolled, so it keeps following.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onScroll = () => setFollowing(box.scrollHeight - box.scrollTop <= box.clientHeight + 24);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => box.removeEventListener("scroll", onScroll);
  }, []);

  function download() {
    const blob = new Blob([visible.map(formatLogLine).join("\n") + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="relative flex h-120 flex-col overflow-hidden rounded-card border border-log-border bg-log-bg text-log-text">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-log-border bg-log-surface px-2 py-1.5">
        <button type="button" aria-pressed={problemsOnly} onClick={() => setProblemsOnly(!problemsOnly)} className={cn(chip, logFocus)}>
          Errors and warnings <span className="tabular">{problemCount.toLocaleString("en-US")}</span>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-3 text-caption text-log-muted tabular">
          {polling && (
            <span className="flex items-center gap-1.5 text-log-success">
              <span aria-hidden data-kind="pulse" className="status-light" />
              Live
            </span>
          )}
          <span>{pluralize(visible.length, "line")}</span>
          <span className="flex items-center gap-1">
            <PanelButton label={copied ? "Copied" : "Copy shown lines"} icon={copied ? Check : Copy} onClick={() => void copy(visible.map(formatLogLine).join("\n"))} />
            <PanelButton label="Download as .txt" icon={Download} onClick={download} />
          </span>
        </div>
      </div>

      <div ref={boxRef} tabIndex={0} role="region" aria-label="Runtime logs" className={cn("log-scroll min-h-0 flex-1 overflow-y-auto py-2 font-mono text-caption", logFocus)}>
        {hasOlder && (
          <div className="flex justify-center pb-2">
            <button type="button" disabled={loadingOlder} onClick={onLoadOlder} className={cn(chip, "font-sans", logFocus)}>
              {loadingOlder ? "Loading older lines…" : "Load older lines"}
            </button>
          </div>
        )}
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center font-sans text-body text-log-muted">
            <Mascot frozen state="idle" expression="somnolent" size={44} paper="var(--log-bg)" />
            <p className="max-w-sm">
              {lines.length > 0 ? `None of the ${pluralize(lines.length, "loaded line")} match these filters.` : emptyText}
              {lines.length === 0 && hasOlder && " Older lines haven't been searched yet."}
            </p>
          </div>
        ) : (
          visible.map((line, i) => {
            const meta = LEVELS[line.level];
            const Icon = meta.icon;
            const date = new Date(line.timestamp);
            const newDay = i === 0 || new Date(visible[i - 1].timestamp).toDateString() !== date.toDateString();
            return (
              <Fragment key={line.id}>
                {newDay && <p className="px-3 py-1 text-log-muted select-none">{dayFormat.format(date)}</p>}
                <div className={cn("flex items-start gap-3 px-3 hover:bg-log-surface", meta.row, meta.text)}>
                <time dateTime={line.timestamp} title={date.toLocaleString()} className="w-16 shrink-0 text-log-muted tabular select-none">
                  {timeFormat.format(date)}
                </time>
                <span className="flex h-4 w-3.5 shrink-0 items-center">
                  {Icon && <Icon width={14} height={14} strokeWidth={1.75} aria-label={line.level === "ERROR" ? "error" : "warning"} />}
                </span>
                <span className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">
                  {line.message}
                  {line.truncated && <span className="text-log-muted"> … cut, this line is longer than 8,000 characters</span>}
                </span>
                </div>
              </Fragment>
            );
          })
        )}
      </div>

      {!following && visible.length > 0 && (
        <button
          type="button"
          onClick={() => setFollowing(true)}
          className={cn("absolute bottom-3 left-1/2 inline-flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-control border border-log-border bg-log-surface px-3 text-caption text-log-text hover:bg-log-border", logFocus)}
        >
          <ArrowDown width={14} height={14} strokeWidth={1.75} aria-hidden />
          Jump to latest
        </button>
      )}
    </div>
  );
}

function PanelButton({ label, icon: Icon, onClick }: { label: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <Tooltip content={label}>
      <button type="button" aria-label={label} onClick={onClick} className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-control text-log-muted hover:bg-log-border hover:text-log-text", logFocus)}>
        <Icon width={14} height={14} strokeWidth={1.75} aria-hidden />
      </button>
    </Tooltip>
  );
}
