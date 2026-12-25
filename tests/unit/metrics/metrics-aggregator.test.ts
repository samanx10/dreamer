import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * A tiny in-memory stand-in for the ioredis surface flushMetrics uses:
 * SMEMBERS, MULTI (GETDEL + PFCOUNT + LRANGE + DEL) and a pipeline (DEL + SREM). HLLs are
 * modelled as a plain number (their PFCOUNT).
 */
function createFakeRedis() {
  const strings = new Map<string, string>();
  const hll = new Map<string, number>();
  const set = new Set<string>();
  const lists = new Map<string, string[]>();
  const stats = { multiExecs: 0, pipelineExecs: 0 };

  const redis = {
    strings,
    hll,
    set,
    lists,
    stats,
    smembers: vi.fn(async () => [...set]),
    multi: vi.fn(() => {
      const ops: (() => unknown)[] = [];
      const builder = {
        getdel(key: string) {
          ops.push(() => {
            const v = strings.get(key) ?? null;
            strings.delete(key);
            return v;
          });
          return builder;
        },
        pfcount(key: string) {
          ops.push(() => hll.get(key) ?? 0);
          return builder;
        },
        lrange(key: string) {
          ops.push(() => lists.get(key) ?? []);
          return builder;
        },
        del(key: string) {
          ops.push(() => Number(lists.delete(key)));
          return builder;
        },
        async exec() {
          stats.multiExecs += 1;
          return ops.map((op) => [null, op()]);
        },
      };
      return builder;
    }),
    pipeline: vi.fn(() => {
      const ops: (() => unknown)[] = [];
      const builder = {
        del: vi.fn((...keys: string[]) => {
          ops.push(() => keys.forEach((k) => (strings.delete(k), hll.delete(k), lists.delete(k))));
          return builder;
        }),
        srem: vi.fn((_key: string, member: string) => {
          ops.push(() => set.delete(member));
          return builder;
        }),
        async exec() {
          stats.pipelineExecs += 1;
          return ops.map((op) => [null, op()]);
        },
      };
      return builder;
    }),
  };
  return redis;
}

const redisMock = createFakeRedis();
const prismaMock = {
  projectMetricInterval: { upsert: vi.fn() },
  projectPathMetric: { findMany: vi.fn(), deleteMany: vi.fn() },
  $executeRaw: vi.fn().mockResolvedValue(1),
};

vi.mock('@api/lib/redis', () => ({ redis: redisMock }));
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));

const { flushMetrics, METRICS_INTERVAL_MS, FLUSH_CONCURRENCY, PATH_RETENTION_DAYS } = await import('@api/metrics/metrics-aggregator');

const NOW = 1_800_000_000_000 - (1_800_000_000_000 % METRICS_INTERVAL_MS) + 60_000; // 1 min into an interval
const OPEN = NOW - 60_000; // current interval start
const CLOSED = OPEN - METRICS_INTERVAL_MS; // previous interval, already over

function seed(projectId: string, intervalStart: number, values: Partial<Record<string, number>> = {}, visitors = 3) {
  const member = `${projectId}:${intervalStart}`;
  const base = `metrics:${member}`;
  redisMock.set.add(member);
  const defaults = { requests: 10, 'status:2xx': 9, 'status:4xx': 1, bytes: 1000, rt_sum: 500, rt_max: 120 };
  for (const [suffix, v] of Object.entries({ ...defaults, ...values })) redisMock.strings.set(`${base}:${suffix}`, String(v));
  redisMock.hll.set(`${base}:visitors`, visitors);
  return { member, base };
}

beforeEach(() => {
  vi.clearAllMocks();
  redisMock.strings.clear();
  redisMock.hll.clear();
  redisMock.set.clear();
  redisMock.lists.clear();
  redisMock.stats.multiExecs = 0;
  redisMock.stats.pipelineExecs = 0;
  prismaMock.projectMetricInterval.upsert.mockResolvedValue({});
  prismaMock.projectPathMetric.findMany.mockResolvedValue([]);
  prismaMock.projectPathMetric.deleteMany.mockResolvedValue({ count: 0 });
});

describe('flushMetrics', () => {
  it('is a no-op when no intervals are active', async () => {
    await flushMetrics(NOW);
    expect(redisMock.multi).not.toHaveBeenCalled();
    expect(prismaMock.projectMetricInterval.upsert).not.toHaveBeenCalled();
  });

  it('reads every member in one pipelined MULTI and writes the right values', async () => {
    seed('11111111-1111-1111-1111-111111111111', OPEN, {}, 7);
    seed('22222222-2222-2222-2222-222222222222', OPEN, { requests: 4, rt_max: 0 }, 2);

    await flushMetrics(NOW);

    expect(redisMock.stats.multiExecs).toBe(1);
    expect(prismaMock.projectMetricInterval.upsert).toHaveBeenCalledTimes(2);
    const first = prismaMock.projectMetricInterval.upsert.mock.calls.find(
      ([arg]) => arg.create.projectId === '11111111-1111-1111-1111-111111111111'
    )![0];
    expect(first.create).toMatchObject({ requestCount: 10, visitorCount: 7, status2xx: 9, status4xx: 1, responseTimeMaxMs: 120 });
    expect(first.update.requestCount).toEqual({ increment: 10 });
    expect(first.update.visitorCount).toEqual({ set: 7 });
    expect(first.create.bytesTransferred).toBe(1000n);
    // GREATEST() update only for the member that had an rt_max.
    expect(prismaMock.$executeRaw).toHaveBeenCalledTimes(1);
    // Counters were consumed (GETDEL), HLL left alone while the interval is open.
    expect([...redisMock.strings.keys()]).toEqual([]);
    expect(redisMock.hll.size).toBe(2);
    expect(redisMock.set.size).toBe(2);
  });

  it(`never runs more than FLUSH_CONCURRENCY (${FLUSH_CONCURRENCY}) Postgres writes at once`, async () => {
    for (let i = 0; i < 30; i++) seed(`project-${i}`, OPEN);

    let inFlight = 0;
    let peak = 0;
    prismaMock.projectMetricInterval.upsert.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return {};
    });

    await flushMetrics(NOW);

    expect(prismaMock.projectMetricInterval.upsert).toHaveBeenCalledTimes(30);
    expect(peak).toBe(FLUSH_CONCURRENCY);
  });

  it('closed intervals drop their HLL and set member after the final write; open ones stay', async () => {
    const closed = seed('project-closed', CLOSED);
    const open = seed('project-open', OPEN);

    await flushMetrics(NOW);

    expect(redisMock.set.has(closed.member)).toBe(false);
    expect(redisMock.hll.has(`${closed.base}:visitors`)).toBe(false);
    expect(redisMock.set.has(open.member)).toBe(true);
    expect(redisMock.hll.has(`${open.base}:visitors`)).toBe(true);
  });

  it("a deleted project's member (FK violation) has its keys dropped with a log line instead of failing every flush", async () => {
    const gone = seed('project-gone', OPEN);
    const alive = seed('project-alive', OPEN);
    redisMock.strings.set(`${gone.base}:rt_max`, '999'); // left behind keys get removed too
    prismaMock.projectMetricInterval.upsert.mockImplementation(async ({ create }: { create: { projectId: string } }) => {
      if (create.projectId === 'project-gone') throw Object.assign(new Error('Foreign key constraint violated'), { code: 'P2003' });
      return {};
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await flushMetrics(NOW);

    expect(redisMock.set.has(gone.member)).toBe(false);
    expect(redisMock.hll.has(`${gone.base}:visitors`)).toBe(false);
    expect(redisMock.set.has(alive.member)).toBe(true); // still open, untouched
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();

    // Next flush doesn't touch it again.
    prismaMock.projectMetricInterval.upsert.mockClear();
    await flushMetrics(NOW);
    expect(prismaMock.projectMetricInterval.upsert).toHaveBeenCalledTimes(1);
  });

  it('any other DB error is logged and the member is kept for the next sweep; other members still flush', async () => {
    const bad = seed('project-bad', CLOSED);
    seed('project-good', CLOSED);
    prismaMock.projectMetricInterval.upsert.mockImplementation(async ({ create }: { create: { projectId: string } }) => {
      if (create.projectId === 'project-bad') throw new Error('connection reset');
      return {};
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await flushMetrics(NOW);

    expect(redisMock.set.has(bad.member)).toBe(true);
    expect(redisMock.set.has('project-good:' + CLOSED)).toBe(false);
    errorSpy.mockRestore();
  });

  it('a Redis read failure loses nothing and does not throw', async () => {
    seed('project-x', OPEN);
    redisMock.multi.mockImplementationOnce(() => ({
      getdel() {
        return this;
      },
      pfcount() {
        return this;
      },
      lrange() {
        return this;
      },
      del() {
        return this;
      },
      exec: async () => {
        throw new Error('READONLY');
      },
    }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(flushMetrics(NOW)).resolves.toBeUndefined();
    expect(prismaMock.projectMetricInterval.upsert).not.toHaveBeenCalled();
    expect(redisMock.strings.get('metrics:project-x:' + OPEN + ':requests')).toBe('10');
    errorSpy.mockRestore();
  });

  /** The $executeRaw call whose SQL contains `text`, as its bound values. */
  function rawValues(text: string): unknown[] | undefined {
    return prismaMock.$executeRaw.mock.calls.find(([strings]) => (strings as string[]).join('?').includes(text))?.slice(1);
  }

  it("merges every proxy flush's histogram and paths into the interval", async () => {
    const { base } = seed('project-new', OPEN);
    redisMock.lists.set(`${base}:deltas`, [
      JSON.stringify({ v: 1, lat: [[2, 3]], paths: [['/', 2, 0, 0], ['/a', 1, 1, 0]], other: [0, 0, 0] }),
      JSON.stringify({ v: 1, lat: [[2, 1], [30, 1]], paths: [['/', 1, 0, 1]], other: [1, 0, 0] }),
    ]);

    await flushMetrics(NOW);

    const histogram = rawValues('latencyHistogram')![1] as number[];
    expect(histogram).toHaveLength(31);
    expect([histogram[2], histogram[30], histogram.reduce((a, b) => a + b, 0)]).toEqual([4, 1, 5]);
    expect(rawValues('INSERT INTO "ProjectPathMetric"')!.slice(2)).toEqual([['/', '/a', '(other)'], [3, 1, 1], [0, 1, 0], [1, 0, 0]]);
    expect(redisMock.lists.size).toBe(0);
  });

  it('an older proxy (counters only) writes no histogram and no paths', async () => {
    seed('project-old', OPEN);
    await flushMetrics(NOW);
    expect(rawValues('latencyHistogram')![1]).toEqual([]); // empty adds nothing, not a row of zeros
    expect(rawValues('INSERT INTO "ProjectPathMetric"')).toBeUndefined();
  });

  it('deletes expired path rows at most once an hour', async () => {
    const later = NOW + 5 * 60 * 60 * 1000;
    await flushMetrics(later);
    await flushMetrics(later + 120_000);
    expect(prismaMock.projectPathMetric.deleteMany).toHaveBeenCalledTimes(1);
    const { lt } = prismaMock.projectPathMetric.deleteMany.mock.calls[0][0].where.intervalStart;
    expect(later - lt.getTime()).toBe(PATH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  });
});
