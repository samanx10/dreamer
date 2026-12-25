"use client";

import { AlertCircle, AlertTriangle, ArrowDown, Bug, Check, ChevronRight, Clock, Copy, Download, Search, Terminal, type LucideIcon } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Mascot } from "@/components/mascot/Mascot";
import { useCopy } from "@/components/ui/CopyButton";
import { Tooltip } from "@/components/ui/Tooltip";
import type { LogLevel, LogLine } from "@/lib/dashboard-types";
import { formatDuration, pluralize } from "@/lib/format";
import { groupLogSteps, type LogStepId } from "@/lib/log-steps";
import { useStoredChoice } from "@/lib/use-stored-choice";
import { cn } from "@/lib/utils";

/** How the stream is doing: shown in the toolbar instead of a permanent "Live". */
export type LogStreamState = "live" | "connecting" | "ended";

const LEVELS: Record<LogLevel, { label: string; text: string; icon: LucideIcon | null; row?: string }> = {
  ERROR: { label: "Errors", text: "text-log-error", icon: AlertCircle, row: "bg-log-error/10" },
  WARN: { label: "Warnings", text: "text-log-warn", icon: AlertTriangle, row: "bg-log-warn/5" },
  SYSTEM: { label: "System", text: "text-log-info", icon: Terminal },
  // INFO is most lines (raw build output): no icon, so only deviations draw the eye.
  INFO: { label: "Info", text: "text-log-text", icon: null },
  DEBUG: { label: "Debug", text: "text-log-muted", icon: Bug },
};

const LEVEL_ORDER: LogLevel[] = ["ERROR", "WARN", "SYSTEM", "INFO", "DEBUG"];

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

const logFocus = "outline-hidden focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-log-info";

function formatLine(log: LogLine): string {
  return `${new Date(log.timestamp).toISOString()} ${log.level.padEnd(6)} ${log.source ? `[${log.source}] ` : ""}${log.message}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function Highlight({ text, pattern }: { text: string; pattern: RegExp | null }) {
  if (!pattern) return <>{text}</>;
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-chip bg-log-info/30 text-log-text">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

function ToolbarButton({ label, icon: Icon, onClick, pressed, children }: { label: string; icon: LucideIcon; onClick: () => void; pressed?: boolean; children?: ReactNode }) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center rounded-control text-log-muted transition-colors duration-instant hover:bg-log-border hover:text-log-text aria-pressed:bg-log-border aria-pressed:text-log-text",
          logFocus,
        )}
      >
        <Icon width={14} height={14} strokeWidth={1.75} aria-hidden />
        {children}
      </button>
    </Tooltip>
  );
}

/** Memoized: a long log re-renders on every streamed line. */
const LogRow = memo(function LogRow({ log, pattern, showTime }: { log: LogLine; pattern: RegExp | null; showTime: boolean }) {
  const meta = LEVELS[log.level] ?? LEVELS.INFO;
  const Icon = meta.icon;
  return (
    <div className={cn("flex items-start gap-3 px-3 hover:bg-log-surface", meta.row, meta.text)}>
      {/* On a phone there is room for one of the two: the time replaces the line number. */}
      <span className={cn("w-10 shrink-0 text-right text-log-muted tabular select-none", showTime && "max-sm:hidden")}>{log.sequence}</span>
      {showTime && (
        <span className="w-14 shrink-0 text-log-muted tabular select-none sm:w-16">{timeFormat.format(new Date(log.timestamp))}</span>
      )}
      <span className="flex h-4 w-3.5 shrink-0 items-center">
        {Icon && <Icon width={14} height={14} strokeWidth={1.75} aria-label={log.level.toLowerCase()} />}
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">
        {log.source && <span className="mr-2 text-log-muted">[{log.source}]</span>}
        <Highlight text={log.message} pattern={pattern} />
      </span>
    </div>
  );
});

/**
 * Build output on the log-* tokens: a dark terminal in both themes. Search
 * highlights matches, level chips narrow to one level, and auto-scroll follows
 * new lines until you scroll up ("Jump to latest" brings it back). Lines sit
 * under the build step that printed them, and each step collapses.
 */
export function LogPanel({
  logs,
  stream,
  fileName,
}: {
  logs: LogLine[];
  stream: LogStreamState;
  /** Base name for the downloaded .txt. */
  fileName: string;
}) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<LogLevel | "ALL">("ALL");
  const [following, setFollowing] = useState(true);
  const [seenCount, setSeenCount] = useState(logs.length);
  const [collapsed, setCollapsed] = useState<ReadonlySet<LogStepId>>(new Set());
  const [time, setTime] = useStoredChoice("dreamer:log-time", ["show", "hide"] as const, "show");
  const showTime = time === "show";
  const containerRef = useRef<HTMLDivElement>(null);
  const { copied, copy } = useCopy();

  const counts = useMemo(() => {
    const result: Record<LogLevel, number> = { ERROR: 0, WARN: 0, SYSTEM: 0, INFO: 0, DEBUG: 0 };
    for (const log of logs) result[log.level] = (result[log.level] ?? 0) + 1;
    return result;
  }, [logs]);

  const needle = query.trim();
  const pattern = useMemo(() => (needle ? new RegExp(`(${escapeRegExp(needle)})`, "gi") : null), [needle]);

  const visible = useMemo(() => {
    const lower = needle.toLowerCase();
    return logs.filter((log) => (level === "ALL" || log.level === level) && (!lower || log.message.toLowerCase().includes(lower)));
  }, [logs, level, needle]);

  const visibleIds = useMemo(() => new Set(visible.map((log) => log.id)), [visible]);
  const steps = useMemo(() => groupLogSteps(logs), [logs]);
  const narrowed = Boolean(needle) || level !== "ALL";

  function toggleStep(id: LogStepId) {
    // Folding changes the height; without this, following would jump to the end.
    setFollowing(false);
    setSeenCount(logs.length);
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const scrollToEnd = useCallback(() => {
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    if (following) scrollToEnd();
  }, [visible, following, scrollToEnd]);

  function handleScroll() {
    const el = containerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop <= el.clientHeight + 24;
    if (atBottom !== following) {
      setFollowing(atBottom);
      setSeenCount(logs.length);
    }
  }

  function jumpToLatest() {
    setFollowing(true);
    scrollToEnd();
  }

  function download() {
    const blob = new Blob([logs.map(formatLine).join("\n") + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const newLines = following ? 0 : Math.max(0, logs.length - seenCount);
  const chips: Array<{ value: LogLevel | "ALL"; label: string; count: number }> = [
    { value: "ALL", label: "All", count: logs.length },
    ...LEVEL_ORDER.filter((l) => counts[l] > 0 || l === level).map((l) => ({ value: l, label: LEVELS[l].label, count: counts[l] })),
  ];

  return (
    <div className="flex h-96 flex-col overflow-hidden rounded-card border border-log-border bg-log-bg text-log-text sm:h-120">
      <div className="flex flex-wrap items-center gap-2 border-b border-log-border bg-log-surface px-2 py-1.5">
        <label className="relative flex min-w-0 flex-1 basis-40 items-center">
          <Search width={14} height={14} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-2 text-log-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
            placeholder="Search logs"
            aria-label="Search logs"
            spellCheck={false}
            className={cn(
              "h-7 w-full min-w-0 rounded-control bg-transparent pr-2 pl-7 font-mono text-caption text-log-text placeholder:text-log-muted hover:bg-log-bg focus-visible:bg-log-bg",
              logFocus,
            )}
          />
        </label>

        <div className="flex shrink-0 items-center gap-3 text-caption text-log-muted tabular">
          {stream === "live" && (
            <span className="flex items-center gap-1.5 text-log-success">
              <span aria-hidden data-kind="pulse" className="status-light" />
              Live
            </span>
          )}
          {stream === "connecting" && <span>Connecting…</span>}
          <span aria-live="polite">
            {needle || level !== "ALL" ? `${visible.length.toLocaleString("en-US")} of ` : ""}
            {logs.length.toLocaleString("en-US")} {logs.length === 1 ? "line" : "lines"}
          </span>
        </div>

        <span aria-hidden className="h-5 w-px shrink-0 bg-log-border" />
        {/* One connected group on the log palette (Cloudscape button group). */}
        <div
          role="group"
          aria-label="Log tools"
          className="flex shrink-0 items-stretch rounded-control border-2 border-log-border divide-x divide-log-border *:rounded-none"
        >
          <ToolbarButton label="Timestamps" icon={Clock} pressed={showTime} onClick={() => setTime(showTime ? "hide" : "show")} />
          <ToolbarButton label={copied ? "Copied" : "Copy all lines"} icon={copied ? Check : Copy} onClick={() => void copy(logs.map(formatLine).join("\n"))} />
          <ToolbarButton label="Download as .txt" icon={Download} onClick={download} />
        </div>
      </div>

      {logs.length > 0 && (
        <div role="group" aria-label="Filter by level" className="flex items-center gap-1 overflow-x-auto border-b border-log-border px-2 py-1.5">
          {chips.map((chip) => {
            const active = level === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                aria-pressed={active}
                onClick={() => setLevel(chip.value)}
                className={cn(
                  "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-chip px-2 text-caption transition-colors duration-instant",
                  active ? "bg-log-border text-log-text" : "text-log-muted hover:bg-log-surface hover:text-log-text",
                  logFocus,
                )}
              >
                <span className={chip.value !== "ALL" && chip.value !== "INFO" ? LEVELS[chip.value].text : undefined}>{chip.label}</span>
                <span className="text-log-muted tabular">{chip.count.toLocaleString("en-US")}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          onScroll={handleScroll}
          role="log"
          aria-label="Build logs"
          tabIndex={0}
          className={cn("scrollbar-visible h-full overflow-y-auto py-2 font-mono text-caption", logFocus, "focus-visible:-outline-offset-2")}
        >
          {visible.length === 0 ? (
            <p className="flex items-center gap-2 px-3 text-log-muted">
              {/* A still Oppy (the timeline's rider is the one that moves): watching, sleepy, or puzzled. */}
              <Mascot
                frozen
                size={20}
                expression={logs.length > 0 ? "confus" : stream === "ended" ? "somnolent" : "attentif"}
                paper="var(--color-log-bg)"
                className="-my-1 text-log-muted"
              />
              {logs.length === 0
                ? stream === "ended"
                  ? "No build output was recorded."
                  : "Waiting for build output…"
                : "No lines match this search."}
            </p>
          ) : (
            steps.map((step) => {
              const lines = step.lines.filter((log) => visibleIds.has(log.id));
              if (lines.length === 0) return null;
              // A search or level filter always shows its matches, even in a collapsed step.
              const open = narrowed || !collapsed.has(step.id);
              return (
                <section key={step.id} aria-label={`${step.label} step`}>
                  <button
                    type="button"
                    aria-expanded={open}
                    disabled={narrowed}
                    onClick={() => toggleStep(step.id)}
                    className={cn(
                      "sticky -top-2 z-10 flex h-7 w-full items-center gap-2 bg-log-surface px-3 text-left text-log-text enabled:hover:bg-log-border",
                      logFocus,
                      "focus-visible:-outline-offset-2",
                    )}
                  >
                    <ChevronRight width={14} height={14} strokeWidth={1.75} aria-hidden className={cn("shrink-0 text-log-muted", open && "rotate-90")} />
                    <span>{step.label}</span>
                    {step.hasError && <AlertCircle width={14} height={14} strokeWidth={1.75} aria-label="has errors" className="shrink-0 text-log-error" />}
                    <span className="ml-auto text-log-muted tabular">
                      {pluralize(lines.length, "line")} · {formatDuration(step.durationMs)}
                    </span>
                  </button>
                  {open && lines.map((log) => <LogRow key={log.id} log={log} pattern={pattern} showTime={showTime} />)}
                </section>
              );
            })
          )}
        </div>

        {!following && visible.length > 0 && (
          <button
            type="button"
            onClick={jumpToLatest}
            className={cn(
              "absolute right-4 bottom-4 inline-flex h-7 items-center gap-1.5 rounded-control border border-log-border bg-log-surface px-2.5 text-caption text-log-text shadow-popover animate-in hover:bg-log-border",
              logFocus,
            )}
          >
            <ArrowDown width={14} height={14} strokeWidth={1.75} aria-hidden />
            Jump to latest
            {newLines > 0 && <span className="text-log-muted tabular">{newLines.toLocaleString("en-US")} new</span>}
          </button>
        )}
      </div>
    </div>
  );
}
