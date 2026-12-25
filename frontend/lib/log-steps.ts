import type { LogLine } from "./dashboard-types";

export type LogStepId = "clone" | "install" | "build" | "upload" | "release";

export interface LogStep {
  id: LogStepId;
  label: string;
  lines: LogLine[];
  hasError: boolean;
  /** From this step's first line to the next step's first line (or its own last line). */
  durationMs: number;
}

/**
 * build-engine announces each phase with a SYSTEM line (script.js,
 * docker-build.js). Only SYSTEM lines count, so a user's own build output can
 * never open a step. Keep the patterns in sync with those files.
 */
const MARKERS: Array<{ id: LogStepId; label: string; pattern: RegExp }> = [
  { id: "clone", label: "Clone", pattern: /^(Build started|Cloning )/ },
  { id: "install", label: "Install", pattern: /^Installing dependencies:/ },
  { id: "build", label: "Build", pattern: /^(Building: |Building container image )/ },
  { id: "upload", label: "Upload", pattern: /^Starting upload/ },
  { id: "release", label: "Release", pattern: /^Image built/ },
];

/** Splits a build log into its phases. Steps only move forward, so a late or repeated marker never reopens one. */
export function groupLogSteps(logs: LogLine[]): LogStep[] {
  const steps: LogStep[] = [];
  let rank = -1;
  for (const log of logs) {
    const found = log.level === "SYSTEM" ? MARKERS.findIndex((m) => m.pattern.test(log.message)) : -1;
    if (found > rank || steps.length === 0) {
      rank = Math.max(found, 0);
      steps.push({ id: MARKERS[rank].id, label: MARKERS[rank].label, lines: [], hasError: false, durationMs: 0 });
    }
    const step = steps[steps.length - 1];
    step.lines.push(log);
    if (log.level === "ERROR") step.hasError = true;
  }
  steps.forEach((step, i) => {
    const end = steps[i + 1]?.lines[0] ?? step.lines[step.lines.length - 1];
    step.durationMs = Math.max(0, new Date(end.timestamp).getTime() - new Date(step.lines[0].timestamp).getTime());
  });
  return steps;
}
