import type { SiteHealth } from './metrics.types';

/** "Right now": the last six 5-minute intervals, whatever range the page shows. */
export const HEALTH_WINDOW_MINUTES = 30;

/** Below this many requests a rate says little, so only a clear failure is called one. */
const ENOUGH_REQUESTS = 20;
/** One or two failed requests are never a verdict on their own. */
const MIN_FAILURES = 3;
const FAILING_RATE = 0.1;
const DEGRADED_RATE = 0.01;
const FAILING_RATE_LOW_TRAFFIC = 0.5;
/** Slow = at least twice its own usual p95, and slow enough for a visitor to notice. */
const SLOW_FACTOR = 2;
const SLOW_FLOOR_MS = 1000;

export interface HealthInput {
  isLive: boolean;
  requests: number;
  serverErrors: number;
  p95Ms: number | null;
  /** p95 of the day before the window. */
  usualP95Ms: number | null;
  lastRequestAt: Date | null;
}

/**
 * Only 5xx counts as a failure: a 4xx is mostly the visitor (or a bot
 * probing for /wp-login.php), and would make every public site look ill.
 */
export function assessHealth(input: HealthInput): SiteHealth {
  const { isLive, requests, serverErrors, p95Ms, usualP95Ms, lastRequestAt } = input;
  const verdict = (status: SiteHealth['status'], reason: SiteHealth['reason'] = null): SiteHealth => ({
    status,
    reason,
    windowMinutes: HEALTH_WINDOW_MINUTES,
    requests,
    serverErrors,
    p95Ms,
    usualP95Ms,
    lastRequestAt: lastRequestAt?.toISOString() ?? null,
  });

  if (!isLive) return verdict('offline');
  if (requests === 0) return verdict('idle');

  const rate = serverErrors / requests;
  const failures = serverErrors >= MIN_FAILURES;
  if (requests < ENOUGH_REQUESTS) {
    return failures && rate >= FAILING_RATE_LOW_TRAFFIC ? verdict('failing', 'server_errors') : verdict('quiet');
  }
  if (failures && rate >= FAILING_RATE) return verdict('failing', 'server_errors');
  if (failures && rate >= DEGRADED_RATE) return verdict('degraded', 'server_errors');
  if (p95Ms !== null && usualP95Ms !== null && p95Ms >= SLOW_FLOOR_MS && p95Ms >= usualP95Ms * SLOW_FACTOR) {
    return verdict('degraded', 'slow');
  }
  return verdict('healthy');
}
