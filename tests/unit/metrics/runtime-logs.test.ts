import '../../setup/test-env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContainerLogsQuery, LogStream } from '@api/lib/docker-engine';
import type { ReadContainerLogs } from '@api/runtime-logs/runtime-logs.service';

const findUnique = vi.fn();
const assertProjectOwnership = vi.fn();
vi.mock('@api/lib/prisma', () => ({ prisma: { deployment: { findUnique } } }));
vi.mock('@api/projects/project.service', () => ({ assertProjectOwnership }));

const { FIRST_WINDOW_MS, getRuntimeLogs, MAX_READS, PAGE_SIZE, POLL_OVERLAP_MS } = await import('@api/runtime-logs/runtime-logs.service');
const { encodeCursor, runtimeLogsQuerySchema } = await import('@api/runtime-logs/runtime-logs.types');

const NOW = Date.parse('2026-12-25T10:00:00Z');
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const MINUTE = 60_000;

/** A Docker timestamp, `ns` nanoseconds into the millisecond. */
const stamp = (ago: number, ns = 0) => new Date(NOW - ago).toISOString().replace('Z', `${String(ns).padStart(6, '0')}Z`);

/** What the container printed, in the order Docker stored it. */
let output: Array<[stream: LogStream, timestamp: string, text: string]>;

/** Behaves like `docker logs`: both ends of the window are inclusive. */
const readLogs = vi.fn<ReadContainerLogs>();
const fakeDocker: ReadContainerLogs = async ({ since, until }, onLine) => {
  for (const [stream, timestamp, text] of output) if (timestamp >= since && (!until || timestamp <= until)) onLine(stream, timestamp, text);
  return 'complete';
};

function parse(query: Record<string, string> = {}) {
  return runtimeLogsQuerySchema.parse({ params: { projectId: PROJECT_ID }, query }).query;
}
const read = (query: Record<string, string> = {}) => getRuntimeLogs(PROJECT_ID, 'u1', parse(query), readLogs);
const sent = (call = 0): ContainerLogsQuery => readLogs.mock.calls[call]![0];

/** Every page, going back in time, joined oldest first. */
async function readAll(query: Record<string, string> = {}) {
  let page = await read(query);
  const lines = [...page.lines];
  for (let i = 0; page.olderCursor && i < 50; i += 1) {
    page = await read({ ...query, cursor: page.olderCursor });
    lines.unshift(...page.lines);
  }
  expect(page.olderCursor).toBeNull();
  return lines;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.resetAllMocks();
  output = [];
  assertProjectOwnership.mockResolvedValue({ activeDeploymentId: 'd1', createdAt: new Date('2026-01-01') });
  findUnique.mockResolvedValue({ type: 'DYNAMIC', appContainerName: 'dreamer-app-shop-d1' });
  readLogs.mockImplementation(fakeDocker);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => vi.useRealTimers());

describe('getRuntimeLogs', () => {
  it('checks ownership before anything is read', async () => {
    assertProjectOwnership.mockRejectedValue(new Error('PROJECT_NOT_FOUND'));
    await expect(read()).rejects.toThrow('PROJECT_NOT_FOUND');
    expect(readLogs).not.toHaveBeenCalled();
  });

  it("reads only the live deployment's container, in the asked range", async () => {
    await read({ range: '15m' });
    expect(findUnique.mock.calls[0]![0].where).toEqual({ id: 'd1' });
    expect(readLogs.mock.calls.every(([query]) => query.name === 'dreamer-app-shop-d1')).toBe(true);
    expect(sent()).toMatchObject({ since: stamp(FIRST_WINDOW_MS), until: undefined });
    expect(readLogs.mock.calls.at(-1)![0].since).toBe(stamp(15 * MINUTE));
  });

  it('never reaches back before the project was created, not even with a made-up cursor', async () => {
    assertProjectOwnership.mockResolvedValue({ activeDeploymentId: 'd1', createdAt: new Date(NOW - MINUTE) });
    await read({ range: '7d' });
    expect(readLogs.mock.calls.at(-1)![0].since).toBe(stamp(MINUTE));
    readLogs.mockClear();
    await read({ cursor: encodeCursor({ since: 0, before: `${stamp(0)}o0` }) });
    expect(readLogs.mock.calls.every(([query]) => query.since >= stamp(MINUTE))).toBe(true);
  });

  it('merges both streams oldest first, with levels and no terminal codes', async () => {
    output = [
      ['stdout', stamp(5), 'GET /cart 200'],
      ['stdout', stamp(2), 'warning: slow query'],
      ['stderr', stamp(4), '\u001b[31mTypeError\u001b[0m: x is undefined\r'],
      ['stderr', stamp(1), 'listening'],
    ];
    const { state, lines, olderCursor } = await read();
    expect(state).toBe('ok');
    expect(olderCursor).toBeNull();
    expect(lines.map((l) => [l.message, l.level, l.source])).toEqual([
      ['GET /cart 200', 'INFO', 'app'],
      ['TypeError: x is undefined', 'ERROR', 'app'],
      ['warning: slow query', 'WARN', 'app'],
      ['listening', 'INFO', 'app'],
    ]);
    expect(lines[0]!.timestamp).toBe(new Date(NOW - 5).toISOString());
  });

  it('cuts very long lines and says so', async () => {
    output = [['stdout', stamp(1), 'x'.repeat(50_000)]];
    const [line] = (await read()).lines;
    expect(line!.message).toHaveLength(8_000);
    expect(line!.truncated).toBe(true);
  });

  it('gives repeated text at the same nanosecond its own id, the same on every read', async () => {
    output = [
      ['stdout', stamp(1_000, 7), 'tick'],
      ['stdout', stamp(1_000, 7), 'tick'],
      ['stderr', stamp(1_000, 7), 'tick'],
      ['stdout', stamp(1_000, 8), 'tick'],
    ];
    const first = (await read()).lines.map((l) => l.id);
    expect(new Set(first).size).toBe(4);

    output.push(['stdout', stamp(1_000, 8), 'tick']);
    vi.setSystemTime(NOW + 2_000);
    const second = (await read({ after: String(NOW - 1_000) })).lines.map((l) => l.id);
    expect(second.filter((id) => first.includes(id))).toEqual(first);
    expect(new Set(second).size).toBe(5);

    // Searching must not renumber what is left.
    output[0]![2] = 'tock';
    expect((await read({ q: 'tick' })).lines.map((l) => l.id)).toEqual(second.filter((id) => id !== first[0]));
  });

  it('pages back through everything once, even when a page ends inside one timestamp', async () => {
    const total = PAGE_SIZE * 2 + 50;
    output = Array.from({ length: total }, (_, i) => ['stdout', stamp(10 * MINUTE - Math.floor(i / 60)), `line ${i}`]);
    const first = await read();
    expect(first.lines).toHaveLength(PAGE_SIZE);
    expect(first.lines.at(-1)!.message).toBe(`line ${total - 1}`);
    const all = await readAll();
    expect(all.map((l) => l.message)).toEqual(output.map(([, , text]) => text));
    expect(new Set(all.map((l) => l.id)).size).toBe(total);
  });

  it('finds old lines of a quiet app within one request', async () => {
    output = [['stdout', stamp(6 * 24 * 60 * MINUTE), 'started']];
    const page = await read({ range: '7d' });
    expect(page.lines.map((l) => l.message)).toEqual(['started']);
    expect(page.olderCursor).toBeNull();
    expect(readLogs.mock.calls.length).toBeLessThanOrEqual(MAX_READS);
  });

  it('a later page keeps the range of the first one', async () => {
    output = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ['stdout', stamp(1_000 - i), `line ${i}`]);
    const { olderCursor } = await read({ range: '1h' });
    vi.setSystemTime(NOW + 30 * MINUTE);
    readLogs.mockClear();
    const older = await read({ cursor: olderCursor! });
    expect(older.lines.map((l) => l.message)).toEqual(['line 0']);
    expect(readLogs.mock.calls.at(-1)![0].since).toBe(stamp(60 * MINUTE));
  });

  it('searches for the literal text', async () => {
    output = [['stdout', stamp(3), 'a.b [x] "q"'], ['stdout', stamp(2), 'aXb'], ['stdout', stamp(1), 'A.B']];
    expect((await read({ q: 'a.b [x] "' })).lines.map((l) => l.message)).toEqual(['a.b [x] "q"']);
    expect((await read({ q: '.*' })).lines).toEqual([]);
  });

  it('polls from just before the last line, and never further back than 15 minutes', async () => {
    await read({ after: String(NOW - 10_000) });
    expect(sent().since).toBe(stamp(10_000 + POLL_OVERLAP_MS));
    await read({ after: String(NOW - 86_400_000) });
    expect(readLogs.mock.calls.at(-1)![0].since).toBe(stamp(15 * MINUTE));
  });

  it('narrows the window when it holds too much, so the newest lines still come first', async () => {
    output = [['stdout', stamp(4 * MINUTE), 'old'], ['stdout', stamp(10), 'new']];
    readLogs.mockImplementation(async (query, onLine) => {
      const from = Date.parse(query.since);
      const to = query.until ? Date.parse(query.until) : NOW;
      if (to - from > 2 * MINUTE) {
        onLine('stdout', stamp(4 * MINUTE), 'old');
        return 'too_large';
      }
      return fakeDocker(query, onLine);
    });
    const page = await read();
    expect(page.lines.at(-1)!.message).toBe('new');
    expect(readLogs.mock.calls.length).toBeLessThanOrEqual(MAX_READS);
    expect(page.olderCursor).not.toBeNull();
  });

  it('a slow later window returns what was found, with a cursor for the rest', async () => {
    output = [['stdout', stamp(10), 'new']];
    readLogs.mockImplementationOnce(fakeDocker).mockResolvedValueOnce('timeout');
    const page = await read();
    expect(page.lines.map((l) => l.message)).toEqual(['new']);
    expect(page.olderCursor).toBe(encodeCursor({ since: NOW - 60 * MINUTE, before: `${stamp(FIRST_WINDOW_MS)}o0` }));
  });

  it.each([
    ['static project', () => findUnique.mockResolvedValue({ type: 'STATIC', appContainerName: null }), 'static'],
    ['nothing live', () => assertProjectOwnership.mockResolvedValue({ activeDeploymentId: null, createdAt: new Date(0) }), 'not_deployed'],
    ['no container recorded', () => findUnique.mockResolvedValue({ type: 'DYNAMIC', appContainerName: null }), 'not_running'],
  ])('%s: a state, and Docker is not asked', async (_name, arrange, state) => {
    arrange();
    expect(await read()).toEqual({ state, lines: [], olderCursor: null });
    expect(readLogs).not.toHaveBeenCalled();
  });

  it('a container that is gone becomes the not_running state', async () => {
    readLogs.mockResolvedValue('no_container');
    expect(await read()).toEqual({ state: 'not_running', lines: [], olderCursor: null });
  });

  it.each([
    ['fails', () => readLogs.mockRejectedValue(new Error('permission denied: /var/run/docker.sock'))],
    ['takes too long at once', () => readLogs.mockResolvedValue('timeout')],
  ])('Docker %s: a 502 without details', async (_name, arrange) => {
    arrange();
    const error = await read().catch((err) => err);
    expect(error).toMatchObject({ statusCode: 502, code: 'RUNTIME_LOGS_UNAVAILABLE' });
    expect(error.message).not.toContain('docker.sock');
  });
});

describe('runtimeLogsQuerySchema', () => {
  const cursor = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  it.each([
    { range: '90d' },
    { cursor: 'garbage' },
    { cursor: cursor({ since: 1, before: '--follow' }) },
    { cursor: cursor({ since: 1, before: '2026-99-99T00:00:00.000000000Zo0' }) },
    { q: 'x'.repeat(201) },
    { after: '-1' },
  ])('rejects %o', (query) => {
    expect(() => parse(query as Record<string, string>)).toThrow();
  });

  it('rejects a cursor together with after', () => {
    const valid = encodeCursor({ since: 1, before: `${stamp(0)}o0` });
    expect(() => parse({ cursor: valid })).not.toThrow();
    expect(() => parse({ cursor: valid, after: '5' })).toThrow();
  });
});
