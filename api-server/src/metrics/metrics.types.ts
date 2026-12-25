import { z } from 'zod';

// NEW. Matches project.types.ts's projectIdParamSchema convention (a
// schema shaped { params: {...} } for validate.middleware.ts), plus a
// `range` query param bounding how far back to aggregate/chart.
export const projectMetricsQuerySchema = z.object({
  params: z.object({ projectId: z.uuid() }),
  query: z.object({
    range: z.enum(['1h', '24h', '7d', '30d']).default('24h'),
  }),
});

export type MetricsRange = z.infer<typeof projectMetricsQuerySchema>['query']['range'];

export interface MetricsSeriesPoint {
  timestamp: string; // ISO — the start of this chart bucket (bucket width varies by range, see metrics.service.ts)
  requests: number;
  /** Sum of per-5-minute approximate unique client IPs in this bucket (exact per-interval for the 1h range's native 5-min buckets). */
  visits: number;
  /** @deprecated Same value as `visits` — kept so the current frontend keeps working. Not a range-wide unique count. */
  visitors: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  avgResponseTimeMs: number;
  /** null when the point has too few measured requests for a percentile. */
  p50Ms: number | null;
  p95Ms: number | null;
  bytesTransferred: number;
}

export interface MetricTotals {
  requests: number;
  /** Sum of per-5-minute approximate unique client IPs — "visits", NOT unique visitors across the range (see metrics.service.ts sumTotals). */
  visits: number;
  /** @deprecated Same value as `visits`, kept for the current frontend. */
  visitors: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  errorRate: number; // (status4xx + status5xx) / requests, 0 when requests is 0
  serverErrorRate: number; // status5xx / requests: the site's own failures, without bots hitting 404s
  avgResponseTimeMs: number; // true mean: total response-time-ms / total requests, both exact sums. Includes the download, unlike the percentiles.
  /**
   * Time to the response headers, from the merged latency histograms. null
   * when latencySamples is below minSamples: never an estimate from the
   * average.
   */
  p50Ms: number | null;
  p95Ms: number | null;
  /** Requests with a measured latency. Lower than `requests` when part of the range predates the histograms. */
  latencySamples: number;
  maxResponseTimeMs: number; // exact peak observed in the range (per-interval max, then max-of-maxes)
  bytesTransferred: number;
}

// Percent change of every comparable total vs. the immediately preceding
// period of the SAME length (e.g. range=24h compares to the 24h before
// that). null when the previous period had a zero baseline (e.g. 0
// requests) — a percent change against zero is undefined, not 0% or
// infinite, so callers (the frontend badge) should render "—" for null
// rather than a number.
export interface MetricComparison {
  requests: number | null;
  visits: number | null;
  /** @deprecated Same value as `visits`. */
  visitors: number | null;
  errorRate: number | null;
  serverErrorRate: number | null;
  avgResponseTimeMs: number | null;
  /** null when either period has too few measured requests. */
  p50Ms: number | null;
  p95Ms: number | null;
  bytesTransferred: number | null;
}

/** How the site is doing right now, independent of the selected range. Rules in health.ts. */
export interface SiteHealth {
  /**
   * offline: nothing is deployed. idle: no requests in the window. quiet:
   * too few to judge. The other three are a verdict on real traffic.
   */
  status: 'healthy' | 'degraded' | 'failing' | 'quiet' | 'idle' | 'offline';
  /** Why, for degraded and failing. */
  reason: 'server_errors' | 'slow' | null;
  windowMinutes: number;
  requests: number;
  serverErrors: number;
  p95Ms: number | null;
  /** p95 of the day before the window. */
  usualP95Ms: number | null;
  /** Start of the last 5-minute interval that had a request, at most 30 days back. */
  lastRequestAt: string | null;
}

export interface TopPath {
  /** Normalised: no query string, identifiers replaced by ":id". */
  path: string;
  requests: number;
  status4xx: number;
  status5xx: number;
}

export interface TopPaths {
  paths: TopPath[];
  /** Requests with a recorded path, the ones on unlisted paths included. */
  totalRequests: number;
}

export interface ProjectMetricsSummary {
  range: MetricsRange;
  totals: MetricTotals;
  previousTotals: MetricTotals;
  comparedToPreviousPeriod: MetricComparison;
  /** One point per bucket over the whole range, quiet ones included. */
  series: MetricsSeriesPoint[];
  /** The period before, point for point. */
  previousSeries: MetricsSeriesPoint[];
  topPaths: TopPaths;
  health: SiteHealth;
  /** Requests a percentile needs before it's reported. */
  minSamples: { p50: number; p95: number };
}
