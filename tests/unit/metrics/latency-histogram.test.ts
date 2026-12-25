import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  emptyHistogram,
  LATENCY_BOUNDS_MS,
  LATENCY_BUCKET_COUNT,
  latencyPercentiles,
  mergeHistogram,
  percentile,
} from '@api/metrics/latency-histogram';

// The proxy's own copy: plain CommonJS without dependencies.
const proxy = createRequire(import.meta.url)('../../../reverse-proxy/request-metrics.js') as {
  LATENCY_BOUNDS_MS: number[];
  latencyBucket: (ms: number) => number;
};

function histogramOf(values: number[]): number[] {
  const histogram = emptyHistogram();
  for (const ms of values) histogram[proxy.latencyBucket(ms)] += 1;
  return histogram;
}

function exact(values: number[], quantile: number): number {
  return [...values].sort((a, b) => a - b)[Math.ceil(quantile * values.length) - 1];
}

describe('latency histogram', () => {
  it('uses the bounds the proxies record with', () => {
    expect(LATENCY_BOUNDS_MS).toEqual(proxy.LATENCY_BOUNDS_MS);
  });

  it('gives percentiles within one bucket of the exact ones', () => {
    // A long tail, like real latencies.
    const values = Array.from({ length: 5_000 }, (_, i) => Math.round(20 + 8 * Math.exp((i / 5_000) * 6)));
    for (const q of [0.5, 0.95]) {
      const actual = exact(values, q);
      const estimate = percentile(histogramOf(values), q)!;
      expect(Math.abs(proxy.latencyBucket(estimate) - proxy.latencyBucket(actual))).toBeLessThanOrEqual(1);
      expect(estimate / actual).toBeGreaterThan(0.7);
      expect(estimate / actual).toBeLessThan(1.42);
    }
  });

  it('merging intervals equals measuring them together, unlike averaging percentiles', () => {
    const quiet = Array.from({ length: 10 }, () => 2_500);
    const busy = Array.from({ length: 990 }, () => 25);
    const merged = histogramOf(quiet);
    mergeHistogram(merged, histogramOf(busy));
    expect(merged).toEqual(histogramOf([...quiet, ...busy]));
    expect(latencyPercentiles(merged).p95).toBeLessThanOrEqual(28);
  });

  it('withholds percentiles until there are enough samples', () => {
    const of = (count: number) => latencyPercentiles(histogramOf(Array.from({ length: count }, () => 30)));
    expect(of(0)).toEqual({ p50: null, p95: null, samples: 0 });
    expect(of(3)).toEqual({ p50: null, p95: null, samples: 3 });
    expect(of(20).p50).not.toBeNull();
    expect(of(99).p95).toBeNull();
    expect(of(100).p95).not.toBeNull();
  });

  it('reports the last bound for anything slower, and ignores rows without a histogram', () => {
    const slow = histogramOf([90_000, 90_000]);
    mergeHistogram(slow, []);
    mergeHistogram(slow, null);
    expect(percentile(slow, 0.5)).toBe(30_000);
    expect(slow).toHaveLength(LATENCY_BUCKET_COUNT);
  });
});
