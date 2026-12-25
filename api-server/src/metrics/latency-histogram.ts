/**
 * Latency histograms: how the proxies' bucket counts become percentiles.
 *
 * The bounds are the ones both proxies record with (reverse-proxy's
 * request-metrics.js and src/request_metrics.rs); a test keeps the copies
 * equal. Stored histograms are read by position, so the list can't change
 * without a new delta version and a migration of old rows.
 */
export const LATENCY_BOUNDS_MS: readonly number[] = [
  1, 2, 3, 4, 5, 7, 10, 14, 20, 28, 40, 56, 80, 110, 150, 200, 280, 400, 560, 800, 1100, 1500, 2000, 2800, 4000, 5600,
  8000, 11000, 15000, 30000,
];

/** One more than the bounds: everything slower than the last one. */
export const LATENCY_BUCKET_COUNT = LATENCY_BOUNDS_MS.length + 1;

/**
 * Fewer requests than this and the percentile isn't reported: at least 10
 * requests on each side for p50, and 5 slower ones for p95.
 */
export const MIN_SAMPLES = { p50: 20, p95: 100 } as const;

export function emptyHistogram(): number[] {
  return new Array<number>(LATENCY_BUCKET_COUNT).fill(0);
}

/** Adds `source` into `target`. A row from before histograms has an empty list and adds nothing. */
export function mergeHistogram(target: number[], source: readonly number[] | null | undefined): void {
  if (!source) return;
  const length = Math.min(source.length, LATENCY_BUCKET_COUNT);
  for (let i = 0; i < length; i += 1) target[i] += source[i];
}

export function sampleCount(histogram: readonly number[]): number {
  return histogram.reduce((sum, count) => sum + count, 0);
}

/**
 * The value `quantile` of the samples are at or below, interpolated inside
 * its bucket, so it's off by less than one bucket (they are about 1.4x
 * apart). Anything past the last bound reports the last bound. null when
 * there are no samples.
 */
export function percentile(histogram: readonly number[], quantile: number): number | null {
  const total = sampleCount(histogram);
  if (total === 0) return null;

  const rank = quantile * total;
  let below = 0;
  for (let i = 0; i < LATENCY_BOUNDS_MS.length; i += 1) {
    const count = histogram[i] ?? 0;
    if (count > 0 && below + count >= rank) {
      const lower = i === 0 ? 0 : LATENCY_BOUNDS_MS[i - 1];
      const value = lower + (LATENCY_BOUNDS_MS[i] - lower) * ((rank - below) / count);
      return Math.max(1, Math.round(value));
    }
    below += count;
  }
  return LATENCY_BOUNDS_MS[LATENCY_BOUNDS_MS.length - 1];
}

/** p50 and p95, each null until there are enough samples to mean something. */
export function latencyPercentiles(histogram: readonly number[]): { p50: number | null; p95: number | null; samples: number } {
  const samples = sampleCount(histogram);
  return {
    p50: samples >= MIN_SAMPLES.p50 ? percentile(histogram, 0.5) : null,
    p95: samples >= MIN_SAMPLES.p95 ? percentile(histogram, 0.95) : null,
    samples,
  };
}
