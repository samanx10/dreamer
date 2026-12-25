"use client";

import { useEffect, useRef } from "react";
import { OPPY_PRIORITY, useOppy } from "@/components/mascot/mascot-context";
import type { SiteHealth } from "@/lib/dashboard-types";

/** A range that loads quicker than this gets no "thinking": there was nothing to wait for. */
const SLOW_LOAD_MS = 400;

/**
 * The corner Oppy on the metrics page. It reacts to what the site's health
 * turned into, once per change: a poll that finds the same problem again
 * stays quiet, and so does a healthy site that was healthy before.
 */
export function useMetricsOppy(health: SiteHealth | undefined, switching: boolean) {
  const { play } = useOppy();
  const seen = useRef<SiteHealth["status"] | null>(null);
  const status = health?.status;

  useEffect(() => {
    if (!status || seen.current === status) return;
    const before = seen.current;
    seen.current = status;
    if (status === "failing") play("alarm", OPPY_PRIORITY.alarm);
    else if (status === "degraded") play("exclaim", OPPY_PRIORITY.status);
    else if (status === "healthy" && (before === "failing" || before === "degraded")) play("wink", OPPY_PRIORITY.status);
  }, [status, play]);

  useEffect(() => {
    if (!switching) return;
    const timer = window.setTimeout(() => play("lookup"), SLOW_LOAD_MS);
    return () => window.clearTimeout(timer);
  }, [switching, play]);
}
