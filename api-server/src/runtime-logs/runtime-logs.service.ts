import { dockerLogs, type ContainerLogsQuery, type ContainerLogsResult, type LogStream, type OnLogLine } from '../lib/docker-engine';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { assertProjectOwnership } from '../projects/project.service';
import {
  encodeCursor,
  RUNTIME_LOG_RANGES,
  type RuntimeLogLine,
  type RuntimeLogsPage,
  type RuntimeLogsQuery,
  type RuntimeLogsState,
} from './runtime-logs.types';

/** The one Docker call runtime logs need. The service takes it as a parameter, so tests pass their own. */
export type ReadContainerLogs = (query: ContainerLogsQuery, onLine: OnLogLine) => Promise<ContainerLogsResult>;

export const PAGE_SIZE = 200;
/** `docker logs` runs one request may make. Past this the client gets the cursor and decides. */
export const MAX_READS = 8;
/** Bytes one run may return, and the time a whole request may take. */
const MAX_READ_BYTES = 16 * 1024 * 1024;
const REQUEST_BUDGET_MS = 8_000;
/** Docker only reads forward, so a page is found by reading windows that go back in time and grow. */
export const FIRST_WINDOW_MS = 5 * 60_000;
const MIN_WINDOW_MS = 1_000;
const WINDOW_FACTOR = 8;
/** The two output streams can be written slightly out of order; a poll looks this far back and the client drops repeats. */
export const POLL_OVERLAP_MS = 5_000;
const MAX_POLL_WINDOW_MS = 15 * 60_000;
const MAX_MESSAGE_LENGTH = 8_000;

const ERROR_LINE = /\b(error|exception|fatal|unhandled|panic)\b|\b\w+(Error|Exception)\b/i;
const WARN_LINE = /\bwarn(ing)?\b/i;
// Terminal colours and other control characters, tabs and newlines kept.
// eslint-disable-next-line no-control-regex
const CONTROL = /\u001b\[[0-9;?]*[ -/]*[@-~]|[\u0000-\u0008\u000b-\u001f\u007f]/g;

/**
 * Where a line stands: its nanosecond timestamp, its stream, and its number
 * among the lines of that stream with the same timestamp. The number is counted
 * before searching or cutting, so a line has the same position on every read.
 */
interface Position {
  timestamp: string;
  stream: LogStream;
  number: number;
}

function comparePositions(a: Position, b: Position): number {
  if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? -1 : 1;
  if (a.stream !== b.stream) return a.stream === 'stdout' ? -1 : 1;
  return a.number - b.number;
}

function toId({ timestamp, stream, number }: Position): string {
  return `${timestamp}${stream === 'stdout' ? 'o' : 'e'}${number}`;
}

/** `id` has passed the cursor schema, or came from toId. */
function fromId(id: string): Position {
  return { timestamp: id.slice(0, 30), stream: id[30] === 'o' ? 'stdout' : 'stderr', number: Number(id.slice(31)) };
}

/** Before every line printed at or after this moment. */
function startOf(ms: number): Position {
  return { timestamp: new Date(ms).toISOString().replace('Z', '000000Z'), stream: 'stdout', number: 0 };
}

/** A guess from the text: Docker records no level. */
function levelOf(text: string): RuntimeLogLine['level'] {
  if (ERROR_LINE.test(text)) return 'ERROR';
  return WARN_LINE.test(text) ? 'WARN' : 'INFO';
}

type FoundLine = Position & { text: string };

function toLine(line: FoundLine): RuntimeLogLine {
  return {
    id: toId(line),
    timestamp: new Date(line.timestamp).toISOString(),
    message: line.text.slice(0, MAX_MESSAGE_LENGTH),
    level: levelOf(line.text),
    source: 'app',
    truncated: line.text.length > MAX_MESSAGE_LENGTH,
  };
}

/** Collects one window: only lines before `before` that contain `term`, and of those only the newest. */
function collector(before: Position | null, term: string | undefined) {
  const newest: Record<LogStream, FoundLine[]> = { stdout: [], stderr: [] };
  const last: Record<LogStream, { timestamp: string; number: number }> = {
    stdout: { timestamp: '', number: 0 },
    stderr: { timestamp: '', number: 0 },
  };
  const trim = (lines: FoundLine[]) => lines.splice(0, Math.max(0, lines.length - (PAGE_SIZE + 1)));

  const onLine: OnLogLine = (stream, timestamp, raw) => {
    const number = last[stream].timestamp === timestamp ? last[stream].number + 1 : 0;
    last[stream] = { timestamp, number };
    if (before && comparePositions({ timestamp, stream, number }, before) >= 0) return;
    const text = raw.replace(CONTROL, '').trimEnd();
    if (term && !text.includes(term)) return;
    newest[stream].push({ timestamp, stream, number, text });
    if (newest[stream].length > 4 * PAGE_SIZE) trim(newest[stream]);
  };
  return { onLine, lines: () => [...newest.stdout, ...newest.stderr].sort(comparePositions) };
}

const empty = (state: RuntimeLogsState): RuntimeLogsPage => ({ state, lines: [], olderCursor: null });

function unavailable(): AppError {
  return new AppError(502, 'RUNTIME_LOGS_UNAVAILABLE', "Couldn't read the logs from Docker. Try again.");
}

/**
 * What the container of the live deployment printed, newest page first. The
 * container name comes from the deployment's own row and never from the request.
 * Docker keeps the output for as long as the container exists.
 */
export async function getRuntimeLogs(
  projectId: string,
  userId: string,
  query: RuntimeLogsQuery,
  readLogs: ReadContainerLogs = dockerLogs
): Promise<RuntimeLogsPage> {
  const project = await assertProjectOwnership(projectId, userId);

  const live = project.activeDeploymentId
    ? await prisma.deployment.findUnique({ where: { id: project.activeDeploymentId }, select: { type: true, appContainerName: true } })
    : null;
  if (!live) return empty('not_deployed');
  if (live.type !== 'DYNAMIC') return empty('static');
  if (!live.appContainerName) return empty('not_running');

  const now = Date.now();
  let since: number;
  if (query.cursor) since = query.cursor.since;
  else if (query.after) since = Math.max(query.after - POLL_OVERLAP_MS, now - MAX_POLL_WINDOW_MS);
  else since = now - RUNTIME_LOG_RANGES[query.range] * 60_000;
  since = Math.max(since, project.createdAt.getTime());

  // Everything from `before` on has been dealt with; null means nothing has.
  let before = query.cursor ? fromId(query.cursor.before) : null;
  let found: FoundLine[] = [];
  let windowMs = FIRST_WINDOW_MS;
  const deadline = now + REQUEST_BUDGET_MS;

  for (let reads = 0; reads < MAX_READS && found.length <= PAGE_SIZE; reads += 1) {
    const end = before ? Date.parse(before.timestamp) : now;
    if (before && comparePositions(before, startOf(since)) <= 0) break;
    const timeoutMs = deadline - Date.now();
    if (timeoutMs <= 0) break;

    const from = startOf(Math.max(since, end - windowMs));
    const window = collector(before, query.q);
    let result: ContainerLogsResult;
    try {
      result = await readLogs(
        { name: live.appContainerName, since: from.timestamp, until: before?.timestamp, maxBytes: MAX_READ_BYTES, timeoutMs },
        window.onLine
      );
    } catch (err) {
      logger.error('Runtime logs: docker logs failed', { projectId, err });
      throw unavailable();
    }

    if (result === 'no_container') return empty('not_running');
    if (result === 'timeout') {
      if (reads > 0 && before) break;
      logger.warn('Runtime logs: docker logs took too long', { projectId });
      throw unavailable();
    }
    if (result === 'too_large' && windowMs > MIN_WINDOW_MS) {
      windowMs = Math.max(MIN_WINDOW_MS, Math.floor(windowMs / WINDOW_FACTOR));
      continue;
    }
    found = [...window.lines(), ...found];
    before = from;
    windowMs *= WINDOW_FACTOR;
  }

  const page = found.slice(-PAGE_SIZE);
  const next = found.length > PAGE_SIZE ? page[0]! : before;
  const hasOlder = next !== null && comparePositions(next, startOf(since)) > 0;
  return { state: 'ok', lines: page.map(toLine), olderCursor: hasOlder ? encodeCursor({ since, before: toId(next) }) : null };
}
