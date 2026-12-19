import rateLimit, { type Options } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import type { Request } from 'express';
import { redis } from '../lib/redis';

/**
 * Counters live in Redis (lib/redis.ts's shared client), not in process
 * memory — with the default MemoryStore every restart got a fresh budget.
 * `prefix` keeps each limiter's keys separate: two limiters sharing one
 * prefix would share one counter per IP.
 */
function createRedisStore(prefix: string) {
  return new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
  });
}

/** Factory so every route can tune its own window/max independently. */
function createRateLimiter(
  prefix: string,
  windowMinutes: number,
  max: number,
  extra: Partial<Pick<Options, 'keyGenerator' | 'skip'>> = {}
) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    standardHeaders: true, // sends RateLimit-* response headers
    legacyHeaders: false,
    message: { error: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' },
    store: createRedisStore(prefix),
    // These are abuse brakes, not the only control: if Redis is briefly
    // unreachable, let the request through (express-rate-limit logs it)
    // rather than taking login down with it. The env-variable reveal quota
    // (env-variables.service.ts) is the one that fails CLOSED.
    passOnStoreError: true,
    ...extra,
  });
}

// Tight limits on the most abuse-prone auth endpoints — blunt brute-force
// without blocking legitimate users.
export const loginRateLimiter = createRateLimiter('login', 15, 30); // 30 attempts / 15 min / IP

/**
 * Same body field loginSchema validates, normalized the same way (trim +
 * lowercase) — this runs BEFORE validate(), so req.body is still raw here.
 */
function loginEmailKey(req: Request): string {
  const email: unknown = req.body?.email;
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

// Per-ACCOUNT brake alongside the per-IP one above. The IP limiter alone
// doesn't stop a password-guessing run spread across many IPs against the
// one admin account; this caps guesses per email no matter where they come
// from. Requests without an email skip it (validate() rejects them anyway).
export const loginEmailRateLimiter = createRateLimiter('login-email', 15, 10, {
  keyGenerator: loginEmailKey,
  skip: (req) => loginEmailKey(req) === '',
}); // 10 attempts / 15 min / email

// Setup only ever succeeds once (see auth.service.ts's setupAdmin) — this
// just blunts scripts hammering the endpoint after it's already 409ing.
export const setupRateLimiter = createRateLimiter('setup', 60, 15);
export const refreshRateLimiter = createRateLimiter('refresh', 15, 90); // refresh fires often — give it room

// Reveal returns a real plaintext secret, so bounded-but-usable: enough for
// clicking through several vars in one sitting, tight enough to blunt a
// scripted reveal-everything sweep against a stolen session.
// env-variables.service.ts adds a second, per-user+project quota on top
// (see assertRevealQuota there).
export const revealEnvVariableRateLimiter = createRateLimiter('reveal-ip', 15, 60);
