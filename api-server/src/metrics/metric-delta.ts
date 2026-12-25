import { emptyHistogram, LATENCY_BUCKET_COUNT } from './latency-histogram';

/** Requests, 4xx responses, 5xx responses. */
export type PathCounts = [requests: number, status4xx: number, status5xx: number];

/** Where a path counts once an interval already has its share of distinct ones. Real paths start with "/". */
export const OTHER_PATHS = '(other)';

/** How many distinct paths one project keeps per 5-minute interval, besides OTHER_PATHS. */
export const MAX_PATHS_PER_INTERVAL = 40;

const MAX_PATH_LENGTH = 160; // ProjectPathMetric.path

export interface MergedDeltas {
  histogram: number[];
  paths: Map<string, PathCounts>;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isCounts(value: unknown[]): value is PathCounts {
  return value.length === 3 && value.every(isCount);
}

function addPath(paths: Map<string, PathCounts>, path: string, counts: PathCounts): void {
  const current = paths.get(path);
  if (!current) {
    paths.set(path, [...counts]);
    return;
  }
  for (let i = 0; i < counts.length; i += 1) current[i] += counts[i];
}

/**
 * Merges the JSON entries the proxies push (metrics-recorder.js's
 * `encodeDelta` documents the format). Entries it doesn't understand, from a
 * newer proxy or damaged, are skipped whole: a missing sample is better than
 * a wrong one.
 */
export function mergeDeltas(entries: readonly string[]): MergedDeltas {
  const histogram = emptyHistogram();
  const paths = new Map<string, PathCounts>();

  for (const entry of entries) {
    let delta: { v?: unknown; lat?: unknown; paths?: unknown; other?: unknown } | null;
    try {
      delta = JSON.parse(entry);
    } catch {
      continue;
    }
    if (!delta || delta.v !== 1 || !Array.isArray(delta.lat) || !Array.isArray(delta.paths) || !Array.isArray(delta.other)) continue;

    const latencyOk = delta.lat.every((pair) => Array.isArray(pair) && isCount(pair[0]) && pair[0] < LATENCY_BUCKET_COUNT && isCount(pair[1]));
    const pathsOk = delta.paths.every(
      (row) => Array.isArray(row) && typeof row[0] === 'string' && row[0].startsWith('/') && row[0].length <= MAX_PATH_LENGTH && isCounts(row.slice(1))
    );
    if (!latencyOk || !pathsOk || !isCounts(delta.other)) continue;

    for (const [bucket, count] of delta.lat as [number, number][]) histogram[bucket] += count;
    for (const [path, ...counts] of delta.paths as [string, ...PathCounts][]) addPath(paths, path, counts);
    if (delta.other[0] > 0) addPath(paths, OTHER_PATHS, delta.other);
  }

  return { histogram, paths };
}

/**
 * Keeps the busiest paths and folds the rest into OTHER_PATHS, counting the
 * paths the interval already has stored. The bound that stops a scanner from
 * filling Postgres with random URLs.
 */
export function limitPaths(paths: ReadonlyMap<string, PathCounts>, stored: ReadonlySet<string>): Map<string, PathCounts> {
  const kept = new Map<string, PathCounts>();
  let room = MAX_PATHS_PER_INTERVAL - [...stored].filter((path) => path !== OTHER_PATHS).length;

  for (const [path, counts] of [...paths].sort(([, a], [, b]) => b[0] - a[0])) {
    if (path === OTHER_PATHS || stored.has(path)) addPath(kept, path, counts);
    else if (room > 0) {
      room -= 1;
      addPath(kept, path, counts);
    } else addPath(kept, OTHER_PATHS, counts);
  }
  return kept;
}
