import type { RuntimeLogLine } from "./dashboard-types";

/** Keeps a tab left open for hours from growing without end. The newest lines win. */
export const MAX_LINES = 5_000;

/** Both lists in time order without repeats: polls overlap. */
export function mergeLogLines(current: RuntimeLogLine[], incoming: RuntimeLogLine[]): RuntimeLogLine[] {
  const known = new Set(current.map((line) => line.id));
  const added = incoming.filter((line) => !known.has(line.id));
  if (added.length === 0) return current;
  // A stable sort: lines of the same millisecond keep the order they came in.
  const merged = [...current, ...added].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return merged.slice(-MAX_LINES);
}

export function formatLogLine(line: RuntimeLogLine): string {
  return `${line.timestamp} ${line.level.padEnd(5)} ${line.message}${line.truncated ? " [cut]" : ""}`;
}
