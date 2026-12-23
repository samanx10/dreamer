import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const findMany = vi.fn();
vi.mock('@api/lib/prisma', () => ({ prisma: { projectMetricInterval: { findMany } } }));
vi.mock('@api/projects/project.service', () => ({ assertProjectOwnership: vi.fn().mockResolvedValue(undefined) }));

const { getProjectMetrics } = await import('@api/metrics/metrics.service');

function row(intervalStart: Date, visitorCount: number, requestCount = 10) {
  return {
    id: `row-${intervalStart.getTime()}`,
    projectId: 'p1',
    intervalStart,
    requestCount,
    visitorCount,
    status2xx: requestCount,
    status3xx: 0,
    status4xx: 0,
    status5xx: 0,
    bytesTransferred: 100n,
    responseTimeSumMs: 50n,
    responseTimeMaxMs: 20,
    updatedAt: intervalStart,
  };
}

beforeEach(() => {
  findMany.mockReset();
});

describe('getProjectMetrics — visits', () => {
  it('reports the sum of per-interval uniques as `visits` (with `visitors` as a same-valued alias)', async () => {
    const now = Date.now();
    const current = [row(new Date(now - 50 * 60_000), 5), row(new Date(now - 45 * 60_000), 7), row(new Date(now - 5 * 60_000), 3)];
    const previous = [row(new Date(now - 90 * 60_000), 10)];
    findMany.mockResolvedValueOnce(current).mockResolvedValueOnce(previous);

    const result = await getProjectMetrics('p1', 'u1', '1h');

    expect(result.totals.visits).toBe(15);
    expect(result.totals.visitors).toBe(result.totals.visits);
    expect(result.comparedToPreviousPeriod.visits).toBe(50);
    expect(result.comparedToPreviousPeriod.visitors).toBe(50);
    expect(result.series).toHaveLength(3);
    for (const point of result.series) expect(point.visitors).toBe(point.visits);
    expect(result.series.map((p) => p.visits).reduce((a, b) => a + b, 0)).toBe(15);
  });
});
