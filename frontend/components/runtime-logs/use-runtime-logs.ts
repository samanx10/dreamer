"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getRuntimeLogs } from "@/lib/dashboard-api";
import type { RuntimeLogLine, RuntimeLogRange, RuntimeLogsPage, RuntimeLogsState } from "@/lib/dashboard-types";
import { mergeLogLines } from "@/lib/runtime-logs";
import { startVisiblePolling } from "@/lib/visible-polling";

const POLL_INTERVAL_MS = 10_000;
/** The API answers a poll for at most 15 minutes back; after a longer break, load afresh instead of leaving a hole. */
const MAX_POLL_GAP_MS = 10 * 60_000;

/** States that only a deploy changes: asking again every 10 seconds is pointless. */
const SETTLED: RuntimeLogsState[] = ["static", "not_deployed", "not_running"];

interface Loaded {
  key: string;
  state: RuntimeLogsState;
  lines: RuntimeLogLine[];
  olderCursor: string | null;
  updatedAt: number;
}

/**
 * Runtime logs for one range and search: the newest page, older pages on
 * request, and new lines every 10 seconds while `live` is on and the tab is
 * visible.
 */
export function useRuntimeLogs(projectId: string, range: RuntimeLogRange, search: string, live: boolean) {
  const key = `${projectId}|${range}|${search}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; error: unknown } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const latest = useRef<Loaded | null>(null);

  const commit = useCallback((next: Loaded) => {
    latest.current = next;
    setLoaded(next);
    setFailure(null);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const known = latest.current?.key === key ? latest.current : null;
      if (known && (!live || SETTLED.includes(known.state))) return;

      const fresh = async () => {
        const page = await getRuntimeLogs(projectId, { range, search });
        if (!cancelled) commit({ key, state: page.state, lines: page.lines, olderCursor: page.olderCursor, updatedAt: Date.now() });
      };

      try {
        if (!known || Date.now() - known.updatedAt > MAX_POLL_GAP_MS) return await fresh();
        const startedAt = Date.now();
        const last = known.lines.at(-1);
        const after = Math.max(last ? Date.parse(last.timestamp) : 0, known.updatedAt - POLL_INTERVAL_MS);
        const page = await getRuntimeLogs(projectId, { range, search, after });
        // More new lines than one page holds: start over from the newest rather than skip some.
        if (page.olderCursor) return await fresh();
        // An older page may have arrived in the meantime.
        const base = latest.current;
        if (!cancelled && base?.key === key) {
          commit({ ...base, state: page.state, lines: mergeLogLines(base.lines, page.lines), updatedAt: startedAt });
        }
      } catch (error) {
        if (!cancelled) setFailure({ key, error });
      } finally {
        if (!cancelled) setReloading(false);
      }
    }

    const stop = startVisiblePolling(load, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      stop();
    };
  }, [projectId, range, search, live, key, reloadKey, commit]);

  const reload = useCallback(() => {
    latest.current = null;
    setReloading(true);
    setReloadKey((n) => n + 1);
  }, []);

  const loadOlder = useCallback(async () => {
    const from = latest.current;
    if (!from?.olderCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page: RuntimeLogsPage = await getRuntimeLogs(projectId, { range, search, cursor: from.olderCursor });
      const base = latest.current;
      if (base?.key === from.key) commit({ ...base, lines: mergeLogLines(base.lines, page.lines), olderCursor: page.olderCursor });
    } catch (error) {
      setFailure({ key: from.key, error });
    } finally {
      setLoadingOlder(false);
    }
  }, [projectId, range, search, loadingOlder, commit]);

  const current = loaded?.key === key ? loaded : null;
  return {
    /** null until the first answer for this range and search. */
    logs: current,
    error: failure?.key === key ? failure.error : null,
    loadOlder,
    loadingOlder,
    reload,
    reloading,
    polling: live && current !== null && !SETTLED.includes(current.state),
  };
}
