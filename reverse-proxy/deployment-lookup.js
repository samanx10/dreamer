const { Pool } = require('pg')
const Redis = require('ioredis')
const dotenv = require('dotenv');
const { pgPoolConfig, poolSettingsFromEnv, warmPool } = require('./db-pool')
const { createRouteResolver } = require('./route-resolver')
const { subscribeRouteInvalidation } = require('./route-invalidation')

dotenv.config();

// Raw pg Pool, not Prisma — this is latency-critical infrastructure every
// request passes through, and it needs exactly one read-only query. Sizing
// and timeouts come from db-pool.js (DB_POOL_* env vars, shared with the
// Rust proxy).
const pool = new Pool(pgPoolConfig())
const poolSettings = poolSettingsFromEnv()

// An idle client whose connection the server closes (Postgres restart,
// network drop) makes pg.Pool emit 'error'. Without a listener that is an
// unhandled 'error' event, which crashes the process. Keeping DB_POOL_MIN
// connections open at all times makes this more likely, so log it instead;
// the pool has already discarded the client.
pool.on('error', (err) => {
    console.error('[db-pool] idle client error:', err.message)
})

const cache = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  // Capped exponential backoff — hammering reconnects during an outage can
  // itself prolong a per-command quota exhaustion.
  retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
})

cache.on("error", (err) => {
  console.error("Redis error:", err);
});

cache.on("connect", () => {
  console.log("Connected to Redis");
});

// L1 (in-process ~5s) -> L2 Redis (30s) -> Postgres, single-flight per
// hostname; see route-resolver.js.
const { resolveRoute, invalidateHosts } = createRouteResolver({ pool, cache })

// A second connection just for SUBSCRIBE (a subscribed connection cannot run
// GET/SET), opened when the server starts listening. api-server publishes on
// `route-invalidate` whenever a project's live deployment changes.
let subscriber
function startRouteInvalidation() {
    if (subscriber) return
    subscriber = cache.duplicate()
    subscriber.on('error', (err) => {
        console.error('[route-invalidate] Redis error:', err.message)
    })
    void subscribeRouteInvalidation(subscriber, invalidateHosts)
}

// Opens DB_POOL_MIN connections in the background at startup, so the first
// cache-miss lookup does not pay for connection setup, then tops the pool
// back up every 30 s (pg-pool does not replace a closed min connection).
// Failures are logged, never thrown: startup must not depend on the database.
let warmTimer
function startPoolWarmer() {
    if (warmTimer || poolSettings.min === 0) return
    void warmPool(pool, poolSettings.min)
    warmTimer = setInterval(() => void warmPool(pool, poolSettings.min), 30_000)
    warmTimer.unref()
}

module.exports = { resolveRoute, startPoolWarmer, startRouteInvalidation }
