import type { LogLine } from "./dashboard-types";

// Terminal colour and cursor codes: Kaniko and some build tools print them even without a terminal.
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

function clean(line: LogLine): LogLine {
  return line.message.includes("\u001b") ? { ...line, message: line.message.replace(ANSI, "") } : line;
}

// Not the sequence alone: a build that ran twice numbers its lines from 1 both times.
const keyOf = (line: LogLine) => `${line.sequence} ${line.message}`;

/** Adds lines to a log kept in sequence order, skipping ones already there. Returns `prev` when nothing is new. */
export function mergeLogs(prev: LogLine[], incoming: LogLine[]): LogLine[] {
  const last = prev[prev.length - 1]?.sequence ?? -Infinity;
  const lines = incoming.map(clean);
  // The usual case while streaming: everything is newer, and already in order.
  if (lines.every((line, i) => line.sequence > (lines[i - 1]?.sequence ?? last))) {
    return lines.length > 0 ? [...prev, ...lines] : prev;
  }
  const seen = new Set(prev.map(keyOf));
  const fresh = lines.filter((line) => !seen.has(keyOf(line)) && seen.add(keyOf(line)));
  if (fresh.length === 0) return prev;
  return [...prev, ...fresh].sort((a, b) => a.sequence - b.sequence);
}
