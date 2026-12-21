// Postgres pool settings, shared by name and default with the Rust proxy
// (src/db.rs). Opening a Postgres connection costs several round trips (TCP,
// SCRAM auth, plus TLS if DATABASE_URL asks for it), which matters most when
// the database is not on the same box. The pg defaults made that cost recur: idleTimeoutMillis 10 s closed every
// connection between two Redis expiries (30 s), so most cache-miss lookups
// paid a full reconnect, and nothing was opened before the first request.
const DEFAULTS = Object.freeze({
    DB_POOL_MAX: 10,
    // Connections opened at startup and kept open even when idle.
    DB_POOL_MIN: 2,
    // Connections above DB_POOL_MIN are closed after this much idle time
    // (0 = never).
    DB_POOL_IDLE_TIMEOUT_MS: 300_000,
    // How long a lookup waits for a pooled connection (including opening a
    // new one) before failing with a 502.
    DB_POOL_ACQUIRE_TIMEOUT_MS: 10_000,
    // Connections are recycled after this age, so credential rotation or a
    // server-side change is picked up without a restart (0 = never).
    DB_POOL_MAX_LIFETIME_MS: 1_800_000,
})

function nonNegativeInt(env, name, fallback) {
    const raw = env[name]
    if (raw === undefined || raw === '') return fallback
    const value = Number.parseInt(raw, 10)
    return Number.isFinite(value) && value >= 0 ? value : fallback
}

function poolSettingsFromEnv(env = process.env) {
    const max = Math.max(1, nonNegativeInt(env, 'DB_POOL_MAX', DEFAULTS.DB_POOL_MAX))
    return {
        max,
        min: Math.min(max, nonNegativeInt(env, 'DB_POOL_MIN', DEFAULTS.DB_POOL_MIN)),
        idleTimeoutMs: nonNegativeInt(env, 'DB_POOL_IDLE_TIMEOUT_MS', DEFAULTS.DB_POOL_IDLE_TIMEOUT_MS),
        // 0 would mean "wait forever" to pg but is not expressible in sqlx,
        // so both proxies treat it as unset.
        acquireTimeoutMs: nonNegativeInt(env, 'DB_POOL_ACQUIRE_TIMEOUT_MS', DEFAULTS.DB_POOL_ACQUIRE_TIMEOUT_MS) || DEFAULTS.DB_POOL_ACQUIRE_TIMEOUT_MS,
        maxLifetimeMs: nonNegativeInt(env, 'DB_POOL_MAX_LIFETIME_MS', DEFAULTS.DB_POOL_MAX_LIFETIME_MS),
    }
}

// Maps the shared settings onto pg.Pool's option names.
function pgPoolConfig(env = process.env) {
    const s = poolSettingsFromEnv(env)
    return {
        connectionString: env.DATABASE_URL,
        max: s.max,
        // pg-pool keeps up to `min` idle clients open, exempt from the idle
        // timeout. It does not open them by itself; warmPool() does.
        min: s.min,
        idleTimeoutMillis: s.idleTimeoutMs,
        connectionTimeoutMillis: s.acquireTimeoutMs,
        maxLifetimeSeconds: Math.ceil(s.maxLifetimeMs / 1000),
    }
}

// Opens connections until the pool holds `min`. Never throws: a database
// that is briefly unreachable at startup must not stop the proxy from
// serving cached routes. Called at startup and then periodically, because
// pg-pool does not replace a min connection that was closed (lifetime
// expiry, server restart).
async function warmPool(pool, min, log = console) {
    const missing = Math.max(0, min - pool.totalCount)
    if (missing === 0) return 0
    const results = await Promise.allSettled(
        Array.from({ length: missing }, async () => {
            const client = await pool.connect()
            client.release()
        })
    )
    const failed = results.filter((r) => r.status === 'rejected')
    if (failed.length > 0) {
        log.warn(`[db-pool] warm-up opened ${missing - failed.length}/${missing} connections:`, failed[0].reason?.message)
    }
    return missing - failed.length
}

module.exports = { DEFAULTS, poolSettingsFromEnv, pgPoolConfig, warmPool }
