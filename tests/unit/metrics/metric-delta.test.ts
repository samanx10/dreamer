import { describe, expect, it } from 'vitest';
import { limitPaths, MAX_PATHS_PER_INTERVAL, mergeDeltas, OTHER_PATHS, type PathCounts } from '@api/metrics/metric-delta';

const valid = { v: 1, lat: [[4, 2]], paths: [['/', 2, 1, 0]], other: [0, 0, 0] };

describe('mergeDeltas', () => {
  it.each([
    ['not JSON', '{'],
    ['null', 'null'],
    ['a newer version', JSON.stringify({ ...valid, v: 2 })],
    ['a bucket that does not exist', JSON.stringify({ ...valid, lat: [[31, 1]] })],
    ['a negative count', JSON.stringify({ ...valid, lat: [[1, -1]] })],
    ['a path that is not one', JSON.stringify({ ...valid, paths: [['(other)', 1, 0, 0]] })],
    ['a path longer than the column', JSON.stringify({ ...valid, paths: [['/' + 'a'.repeat(160), 1, 0, 0]] })],
    ['missing counts', JSON.stringify({ ...valid, paths: [['/', 1]] })],
  ])('skips %s and keeps the rest', (_name, bad) => {
    const { histogram, paths } = mergeDeltas([bad, JSON.stringify(valid)]);
    expect(histogram.reduce((a, b) => a + b, 0)).toBe(2);
    expect([...paths]).toEqual([['/', [2, 1, 0]]]);
  });
});

describe('limitPaths', () => {
  const scan = new Map<string, PathCounts>(Array.from({ length: 500 }, (_, i) => [`/scan-${i}`, [1, 1, 0]]));

  it('keeps the busiest paths and loses no request', () => {
    const kept = limitPaths(new Map([...scan, ['/home', [900, 0, 2]]]), new Set());
    expect(kept.size).toBe(MAX_PATHS_PER_INTERVAL + 1);
    expect(kept.get('/home')).toEqual([900, 0, 2]);
    expect([...kept.values()].reduce((sum, [requests]) => sum + requests, 0)).toBe(1_400);
  });

  it('counts what the interval already has, and always updates those', () => {
    const stored = new Set([OTHER_PATHS, '/about', ...Array.from({ length: MAX_PATHS_PER_INTERVAL - 1 }, (_, i) => `/p-${i}`)]);
    const kept = limitPaths(new Map([...scan, ['/about', [1, 0, 0]]]), stored);
    expect([...kept.keys()].sort()).toEqual([OTHER_PATHS, '/about']);
    expect(kept.get(OTHER_PATHS)).toEqual([500, 500, 0]);
  });
});
