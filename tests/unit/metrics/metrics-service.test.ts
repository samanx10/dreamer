import '../../setup/test-env';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import type { ProjectMetricInterval } from '@api/generated/prisma/client';

const findMany = vi.fn();
const findFirst = vi.fn();
const groupBy = vi.fn();
const aggregate = vi.fn();
const assertProjectOwnership = vi.fn();
vi.mock('@api/lib/prisma', () => ({
  prisma: { projectMetricInterval: { findMany, findFirst }, projectPathMetric: { groupBy, aggregate } },
}));
vi.mock('@api/lib/redis', () => ({ redis: {} }));
vi.mock('@api/projects/project.service', () => ({ assertProjectOwnership }));

const { getProjectMetrics } = await import('@api/metrics/metrics.service');
const { emptyHistogram } = await import('@api/metrics/latency-histogram');

const NOW = new Date('2026-12-25T10:07:00Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

function row(intervalStart: Date, overrides: Partial<ProjectMetricInterval> = {}) {
  const requestCount = overrides.requestCount ?? 10;
  return {
    intervalStart,
    requestCount,
    visitorCount: 5,
    status2xx: requestCount,
    status3xx: 0,
    status4xx: 0,
    status5xx: 0,
    bytesTransferred: 100n,
    responseTimeSumMs: 50n,
    responseTimeMaxMs: 20,
    latencyHistogram: [] as number[],
    ...overrides,
  };
}

/** `count` requests that all took between 40 and 56 ms (bucket 11). */
function measured(count: number): number[] {
  const histogram = emptyHistogram();
  histogram[11] = count;
  return histogram;
}

function mockRows(rows: ReturnType<typeof row>[]) {
  findMany.mockImplementation(async ({ where }: { where: { intervalStart: { gte: Date; lt?: Date } } }) => {
    const { gte, lt } = where.intervalStart;
    return rows.filter((r) => r.intervalStart >= gte && (!lt || r.intervalStart < lt));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.clearAllMocks();
  assertProjectOwnership.mockResolvedValue({ id: 'p1', activeDeploymentId: 'd1' });
  findFirst.mockResolvedValue(null);
  groupBy.mockResolvedValue([]);
  aggregate.mockResolvedValue({ _sum: { requestCount: null } });
});

afterEach(() => vi.useRealTimers());

describe('getProjectMetrics', () => {
  it('reports the sum of per-interval uniques as `visits` (with `visitors` as a same-valued alias)', async () => {
    mockRows([
      row(minutesAgo(52), { visitorCount: 5 }),
      row(minutesAgo(47), { visitorCount: 7 }),
      row(minutesAgo(7), { visitorCount: 3 }),
      row(minutesAgo(92), { visitorCount: 10 }),
    ]);
    const result = await getProjectMetrics('p1', 'u1', '1h');

    expect(result.totals.visits).toBe(15);
    expect(result.totals.visitors).toBe(result.totals.visits);
    expect(result.comparedToPreviousPeriod.visits).toBe(50);
    expect(result.comparedToPreviousPeriod.visitors).toBe(50);
    for (const point of result.series) expect(point.visitors).toBe(point.visits);
    expect(result.series.map((p) => p.visits).reduce((a, b) => a + b, 0)).toBe(15);
  });

  it.each([
    ['1h', 12],
    ['24h', 48],
    ['7d', 56],
    ['30d', 30],
  ] as const)('%s has %i points in both series, quiet ones as zero', async (range, points) => {
    mockRows([row(minutesAgo(7))]);
    const { series, previousSeries } = await getProjectMetrics('p1', 'u1', range);
    expect(series).toHaveLength(points);
    expect(previousSeries).toHaveLength(points);
    expect(series.filter((p) => p.requests > 0)).toHaveLength(1);
    expect(series[0]).toMatchObject({ requests: 0, p50Ms: null, p95Ms: null });
    // The last point ends with the open 5-minute interval.
    const width = Date.parse(series[1].timestamp) - Date.parse(series[0].timestamp);
    expect(Date.parse(series[points - 1].timestamp) + width).toBe(Date.parse('2026-12-25T10:10:00Z'));
  });

  it('takes percentiles from the merged histograms of all intervals', async () => {
    mockRows([
      row(minutesAgo(27), { requestCount: 60, latencyHistogram: measured(60) }),
      row(minutesAgo(7), { requestCount: 60, latencyHistogram: measured(60) }),
    ]);
    const { totals, series, comparedToPreviousPeriod } = await getProjectMetrics('p1', 'u1', '1h');
    expect(totals.latencySamples).toBe(120);
    expect(totals.p50Ms).toBe(48);
    expect(totals.p95Ms).toBe(55);
    // Enough for the hour, not for either 5-minute point.
    expect(series.map((p) => p.p95Ms)).toEqual(new Array(12).fill(null));
    expect(comparedToPreviousPeriod.p95Ms).toBeNull();
  });

  it('never makes up a percentile for rows from before the histograms', async () => {
    mockRows([row(minutesAgo(7), { requestCount: 5_000, responseTimeSumMs: 900_000n })]);
    const { totals, health } = await getProjectMetrics('p1', 'u1', '24h');
    expect(totals).toMatchObject({ requests: 5_000, latencySamples: 0, p50Ms: null, p95Ms: null, avgResponseTimeMs: 180 });
    expect(health).toMatchObject({ status: 'healthy', p95Ms: null });
  });

  it('separates server errors from client errors', async () => {
    mockRows([row(minutesAgo(7), { requestCount: 200, status2xx: 100, status4xx: 90, status5xx: 10 })]);
    const { totals, comparedToPreviousPeriod } = await getProjectMetrics('p1', 'u1', '1h');
    expect(totals.errorRate).toBe(0.5);
    expect(totals.serverErrorRate).toBe(0.05);
    expect(comparedToPreviousPeriod.serverErrorRate).toBeNull(); // no requests before
  });

  it("judges health by the last 30 minutes, not by the selected range", async () => {
    findFirst.mockResolvedValue({ intervalStart: minutesAgo(7) });
    mockRows([
      row(minutesAgo(7), { requestCount: 100, status2xx: 50, status5xx: 50 }),
      row(minutesAgo(300), { requestCount: 100_000 }),
    ]);
    const { health } = await getProjectMetrics('p1', 'u1', '30d');
    expect(health).toMatchObject({ status: 'failing', reason: 'server_errors', requests: 100, serverErrors: 50, lastRequestAt: minutesAgo(7).toISOString() });
  });

  it('returns top paths with the total they are a share of', async () => {
    mockRows([]);
    groupBy.mockResolvedValue([{ path: '/blog/:id', _sum: { requestCount: 30, status4xx: 2, status5xx: 0 } }]);
    aggregate.mockResolvedValue({ _sum: { requestCount: 45 } });
    const { topPaths } = await getProjectMetrics('p1', 'u1', '1h');
    expect(topPaths).toEqual({ paths: [{ path: '/blog/:id', requests: 30, status4xx: 2, status5xx: 0 }], totalRequests: 45 });
    expect(groupBy.mock.calls[0][0].where.path).toEqual({ not: '(other)' });
  });

  it("reads nothing for someone else's project", async () => {
    assertProjectOwnership.mockRejectedValue(new Error('PROJECT_NOT_FOUND'));
    await expect(getProjectMetrics('p1', 'intruder', '1h')).rejects.toThrow('PROJECT_NOT_FOUND');
    expect(findMany).not.toHaveBeenCalled();
    expect(groupBy).not.toHaveBeenCalled();
  });
});
