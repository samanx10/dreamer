import { prisma } from '../lib/prisma';
import { assertProjectOwnership } from '../projects/project.service';
import type {
  MetricComparison,
  MetricsRange,
  MetricsSeriesPoint,
  MetricTotals,
  ProjectMetricsSummary,
  SiteHealth,
  TopPaths,
} from './metrics.types';
import { assessHealth, HEALTH_WINDOW_MINUTES } from './health';
import { emptyHistogram, latencyPercentiles, mergeHistogram, MIN_SAMPLES } from './latency-histogram';
import { OTHER_PATHS } from './metric-delta';
import { METRICS_INTERVAL_MS } from './metrics-aggregator';
import type { ProjectMetricInterval } from '../generated/prisma/client';

const RANGE_TO_MS: Record<MetricsRange, number> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

// Chart bucket width per range — wider ranges get coarser buckets so the
// series response stays a reasonable size (1h: 12 points, 24h: 48, 7d: 56,
// 30d: 30) instead of returning every raw 5-minute row for a month. The raw
// storage granularity (ProjectMetricInterval, 5 min) never changes — only
// how many raw rows get summed into each returned point.
const RANGE_TO_BUCKET_MS: Record<MetricsRange, number> = {
  '1h': 5 * 60 * 1000, // native — no downsampling
  '24h': 30 * 60 * 1000,
  '7d': 3 * 60 * 60 * 1000,
  '30d': 24 * 60 * 60 * 1000,
};

const TOP_PATHS_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const ROW_FIELDS = {
  intervalStart: true,
  requestCount: true,
  visitorCount: true,
  status2xx: true,
  status3xx: true,
  status4xx: true,
  status5xx: true,
  bytesTransferred: true,
  responseTimeSumMs: true,
  responseTimeMaxMs: true,
  latencyHistogram: true,
} as const;

type MetricRow = Pick<ProjectMetricInterval, keyof typeof ROW_FIELDS>;

function emptyTotals(): MetricTotals {
  return {
    requests: 0,
    visits: 0,
    visitors: 0,
    status2xx: 0,
    status3xx: 0,
    status4xx: 0,
    status5xx: 0,
    errorRate: 0,
    serverErrorRate: 0,
    avgResponseTimeMs: 0,
    p50Ms: null,
    p95Ms: null,
    latencySamples: 0,
    maxResponseTimeMs: 0,
    bytesTransferred: 0,
  };
}

function sumTotals(rows: readonly MetricRow[]): MetricTotals {
  const totals = emptyTotals();
  const histogram = emptyHistogram();
  let responseTimeSumMs = 0n;

  for (const row of rows) {
    totals.requests += row.requestCount;
    // VISITS, not unique visitors: the SUM of each 5-minute interval's
    // approximate distinct-IP count, so someone active in 12 intervals
    // counts 12 times. A true range-wide unique count would need PFCOUNT
    // over the union of the interval HLL keys, but those don't survive:
    // metrics-recorder.js gives them a 1h TTL and metrics-aggregator.ts
    // deletes each one as soon as its interval closes and is flushed. No
    // range here (1h..30d) can be answered from them, so the number is
    // labelled for what it is.
    totals.visits += row.visitorCount;
    totals.status2xx += row.status2xx;
    totals.status3xx += row.status3xx;
    totals.status4xx += row.status4xx;
    totals.status5xx += row.status5xx;
    totals.bytesTransferred += Number(row.bytesTransferred);
    totals.maxResponseTimeMs = Math.max(totals.maxResponseTimeMs, row.responseTimeMaxMs);
    responseTimeSumMs += row.responseTimeSumMs;
    mergeHistogram(histogram, row.latencyHistogram);
  }

  // Deprecated alias kept for the current frontend; same number as visits.
  totals.visitors = totals.visits;

  totals.errorRate = totals.requests > 0 ? (totals.status4xx + totals.status5xx) / totals.requests : 0;
  totals.serverErrorRate = totals.requests > 0 ? totals.status5xx / totals.requests : 0;
  totals.avgResponseTimeMs = totals.requests > 0 ? Number(responseTimeSumMs) / totals.requests : 0;

  const latency = latencyPercentiles(histogram);
  totals.p50Ms = latency.p50;
  totals.p95Ms = latency.p95;
  totals.latencySamples = latency.samples;

  return totals;
}

/** One point per bucket from `start`, quiet buckets included, so a chart shows a gap in traffic as a gap. */
function buildSeries(rows: readonly MetricRow[], start: number, rangeMs: number, bucketMs: number): MetricsSeriesPoint[] {
  const buckets: MetricRow[][] = Array.from({ length: Math.ceil(rangeMs / bucketMs) }, () => []);
  for (const row of rows) buckets[Math.floor((row.intervalStart.getTime() - start) / bucketMs)]?.push(row);

  return buckets.map((bucketRows, i) => {
    const totals = sumTotals(bucketRows);
    return {
      timestamp: new Date(start + i * bucketMs).toISOString(),
      requests: totals.requests,
      visits: totals.visits,
      visitors: totals.visits,
      status2xx: totals.status2xx,
      status3xx: totals.status3xx,
      status4xx: totals.status4xx,
      status5xx: totals.status5xx,
      avgResponseTimeMs: Math.round(totals.avgResponseTimeMs),
      p50Ms: totals.p50Ms,
      p95Ms: totals.p95Ms,
      bytesTransferred: totals.bytesTransferred,
    };
  });
}

/** percentChange for values that may be missing: no comparison unless both periods have one. */
function changeIfKnown(current: number | null, previous: number | null): number | null {
  return current === null || previous === null ? null : percentChange(current, previous);
}

async function getTopPaths(projectId: string, since: Date): Promise<TopPaths> {
  const where = { projectId, intervalStart: { gte: since } };
  const [rows, all] = await Promise.all([
    prisma.projectPathMetric.groupBy({
      by: ['path'],
      where: { ...where, path: { not: OTHER_PATHS } },
      _sum: { requestCount: true, status4xx: true, status5xx: true },
      orderBy: [{ _sum: { requestCount: 'desc' } }, { path: 'asc' }],
      take: TOP_PATHS_LIMIT,
    }),
    prisma.projectPathMetric.aggregate({ where, _sum: { requestCount: true } }),
  ]);
  return {
    paths: rows.map((row) => ({
      path: row.path,
      requests: row._sum.requestCount ?? 0,
      status4xx: row._sum.status4xx ?? 0,
      status5xx: row._sum.status5xx ?? 0,
    })),
    totalRequests: all._sum.requestCount ?? 0,
  };
}

/** The last HEALTH_WINDOW_MINUTES against the day before them, whatever range the page shows. */
async function getHealth(projectId: string, isLive: boolean, end: number): Promise<SiteHealth> {
  const windowStart = end - HEALTH_WINDOW_MINUTES * 60 * 1000;
  const [rows, lastActive] = await Promise.all([
    prisma.projectMetricInterval.findMany({
      where: { projectId, intervalStart: { gte: new Date(windowStart - DAY_MS) } },
      select: ROW_FIELDS,
    }),
    prisma.projectMetricInterval.findFirst({
      where: { projectId, requestCount: { gt: 0 }, intervalStart: { gte: new Date(end - RANGE_TO_MS['30d']) } },
      orderBy: { intervalStart: 'desc' },
      select: { intervalStart: true },
    }),
  ]);
  const recent = sumTotals(rows.filter((row) => row.intervalStart.getTime() >= windowStart));
  const usual = sumTotals(rows.filter((row) => row.intervalStart.getTime() < windowStart));
  return assessHealth({
    isLive,
    requests: recent.requests,
    serverErrors: recent.status5xx,
    p95Ms: recent.p95Ms,
    usualP95Ms: usual.p95Ms,
    lastRequestAt: lastActive?.intervalStart ?? null,
  });
}

// null when the previous period's baseline was 0 — percent change against
// zero is undefined (not 0%, not +Infinity%), so the frontend renders "—"
// for null instead of a misleading number.
function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

/**
 * NEW. Reads ONLY ProjectMetricInterval (never Redis — that's
 * metrics-aggregator.ts's job). Same ownership-check convention as every
 * other project-scoped read in this codebase (assertProjectOwnership 404s
 * if the project doesn't exist or isn't this user's, before any query
 * runs).
 *
 * Also computes a period-over-period comparison: the current range against
 * the immediately preceding range of equal length (e.g. "last 24h" vs "the
 * 24h before that") — this is what the frontend's %inc/%dec badges read.
 */
export async function getProjectMetrics(
  projectId: string,
  userId: string,
  range: MetricsRange
): Promise<ProjectMetricsSummary> {
  const project = await assertProjectOwnership(projectId, userId);

  const rangeMs = RANGE_TO_MS[range];
  const bucketMs = RANGE_TO_BUCKET_MS[range];
  // Aligned to the storage intervals and ending with the open one, so both
  // periods cover the same number of whole intervals.
  const end = (Math.floor(Date.now() / METRICS_INTERVAL_MS) + 1) * METRICS_INTERVAL_MS;
  const since = end - rangeMs;
  const previousSince = since - rangeMs;

  const [currentRows, previousRows, topPaths, health] = await Promise.all([
    prisma.projectMetricInterval.findMany({
      where: { projectId, intervalStart: { gte: new Date(since), lt: new Date(end) } },
      orderBy: { intervalStart: 'asc' },
      select: ROW_FIELDS,
    }),
    prisma.projectMetricInterval.findMany({
      where: { projectId, intervalStart: { gte: new Date(previousSince), lt: new Date(since) } },
      select: ROW_FIELDS,
    }),
    getTopPaths(projectId, new Date(since)),
    getHealth(projectId, project.activeDeploymentId !== null, end),
  ]);

  const totals = sumTotals(currentRows);
  const previousTotals = sumTotals(previousRows);

  const comparedToPreviousPeriod: MetricComparison = {
    requests: percentChange(totals.requests, previousTotals.requests),
    visits: percentChange(totals.visits, previousTotals.visits),
    visitors: percentChange(totals.visits, previousTotals.visits),
    // With no requests before there was no error rate either: nothing to compare with, not "no change".
    errorRate: previousTotals.requests === 0 ? null : percentChange(totals.errorRate, previousTotals.errorRate),
    serverErrorRate: previousTotals.requests === 0 ? null : percentChange(totals.serverErrorRate, previousTotals.serverErrorRate),
    avgResponseTimeMs: percentChange(totals.avgResponseTimeMs, previousTotals.avgResponseTimeMs),
    p50Ms: changeIfKnown(totals.p50Ms, previousTotals.p50Ms),
    p95Ms: changeIfKnown(totals.p95Ms, previousTotals.p95Ms),
    bytesTransferred: percentChange(totals.bytesTransferred, previousTotals.bytesTransferred),
  };

  return {
    range,
    totals,
    previousTotals,
    comparedToPreviousPeriod,
    series: buildSeries(currentRows, since, rangeMs, bucketMs),
    previousSeries: buildSeries(previousRows, previousSince, rangeMs, bucketMs),
    topPaths,
    health,
    minSamples: MIN_SAMPLES,
  };
}
