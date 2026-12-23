import { randomUUID } from 'node:crypto';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import { ConflictError } from '../lib/errors';

/**
 * Short Redis mutex around the few steps that change what a project serves
 * and also touch Docker (which can't join a Postgres transaction):
 *
 *   deploy:switch-lock:{projectId}   moving the live pointer — the project's
 *                                    one app container `dreamer-app-{slug}` +
 *                                    project.activeDeploymentId (go-live,
 *                                    promote, rollback, retention)
 *
 * The database writes themselves are still guarded by conditional UPDATEs
 * (claimTransition / the activeDeploymentId compare-and-set), so the lock is
 * only there to keep the running container and the database pointing at the
 * same deployment, and to stop two container swaps for one project from
 * interleaving. If Redis is unreachable the work runs without the lock (same
 * trade-off as the webhook deploy lock): a double fault can leave the wrong
 * container running until the next switch, which a promote fixes.
 */

const RELEASE_SCRIPT = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;
const POLL_MS = 250;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface LockOptions {
  /** How long the lock lives if the holder dies. Must exceed the work it guards. */
  ttlMs: number;
  /** How long to wait for a busy lock before giving up with 409. */
  waitMs: number;
}

export async function withRedisLock<T>(key: string, options: LockOptions, work: () => Promise<T>): Promise<T> {
  const token = randomUUID();
  const deadline = Date.now() + options.waitMs;
  let acquired = false;

  for (;;) {
    try {
      acquired = (await redis.set(key, token, 'PX', options.ttlMs, 'NX')) === 'OK';
    } catch (err) {
      logger.error('Redis lock unavailable — continuing without it', { key, err });
      return work();
    }
    if (acquired) break;
    if (Date.now() >= deadline) {
      throw new ConflictError(
        'Another change to this project\'s live deployment is in progress — try again in a moment',
        'DEPLOYMENT_SWITCH_IN_PROGRESS'
      );
    }
    await sleep(POLL_MS);
  }

  try {
    return await work();
  } finally {
    await redis.eval(RELEASE_SCRIPT, 1, key, token).catch((err: unknown) => {
      logger.error('Failed to release Redis lock (it will expire on its own)', { key, err });
    });
  }
}

export function switchLockKey(projectId: string): string {
  return `deploy:switch-lock:${projectId}`;
}

// ttlMs covers the longest guarded step: a DYNAMIC container swap, which
// waits up to 30s for the new container's health check (waitForHttpReady).

/** For user requests (promote/rollback): fail fast-ish. */
export const USER_SWITCH_LOCK: LockOptions = { ttlMs: 90_000, waitMs: 10_000 };
/** For background work (go-live after a build, retention): wait longer, nobody is watching a spinner. */
export const BACKGROUND_SWITCH_LOCK: LockOptions = { ttlMs: 90_000, waitMs: 90_000 };
