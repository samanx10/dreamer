import { describe, expect, it } from 'vitest';
import { assessHealth, type HealthInput } from '@api/metrics/health';

const base: HealthInput = {
  isLive: true,
  requests: 1_000,
  serverErrors: 0,
  p95Ms: 200,
  usualP95Ms: 180,
  lastRequestAt: new Date('2026-12-25T10:00:00Z'),
};

describe('assessHealth', () => {
  it.each<[string, Partial<HealthInput>, string, string | null]>([
    ['nothing deployed', { isLive: false }, 'offline', null],
    ['no traffic', { requests: 0 }, 'idle', null],
    ['steady traffic', {}, 'healthy', null],
    ['a few stray errors', { serverErrors: 2 }, 'healthy', null],
    ['1% errors', { serverErrors: 10 }, 'degraded', 'server_errors'],
    ['10% errors', { serverErrors: 100 }, 'failing', 'server_errors'],
    ['5 requests, all fine', { requests: 5 }, 'quiet', null],
    ['5 requests, 1 failed', { requests: 5, serverErrors: 1 }, 'quiet', null],
    ['5 requests, 4 failed', { requests: 5, serverErrors: 4 }, 'failing', 'server_errors'],
    ['much slower than usual', { p95Ms: 1_500, usualP95Ms: 300 }, 'degraded', 'slow'],
    ['doubled but still quick', { p95Ms: 400, usualP95Ms: 180 }, 'healthy', null],
    ['always slow', { p95Ms: 3_000, usualP95Ms: 2_800 }, 'healthy', null],
    ['slow with nothing to compare', { p95Ms: 3_000, usualP95Ms: null }, 'healthy', null],
  ])('%s', (_name, input, status, reason) => {
    expect(assessHealth({ ...base, ...input })).toMatchObject({ status, reason });
  });
});
