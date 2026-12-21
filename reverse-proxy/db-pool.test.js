const assert = require('node:assert/strict')
const test = require('node:test')
const { pgPoolConfig, poolSettingsFromEnv, warmPool } = require('./db-pool')

test('pool settings default to the values the Rust proxy uses', () => {
    assert.deepEqual(poolSettingsFromEnv({}), {
        max: 10, min: 2, idleTimeoutMs: 300000, acquireTimeoutMs: 10000, maxLifetimeMs: 1800000,
    })
    assert.deepEqual(pgPoolConfig({ DATABASE_URL: 'postgres://x' }), {
        connectionString: 'postgres://x',
        max: 10,
        min: 2,
        idleTimeoutMillis: 300000,
        connectionTimeoutMillis: 10000,
        maxLifetimeSeconds: 1800,
    })
})

test('pool settings read DB_POOL_* env vars; min is capped at max and bad values are ignored', () => {
    const s = poolSettingsFromEnv({
        DB_POOL_MAX: '4', DB_POOL_MIN: '9', DB_POOL_IDLE_TIMEOUT_MS: '0',
        DB_POOL_ACQUIRE_TIMEOUT_MS: 'soon', DB_POOL_MAX_LIFETIME_MS: '60000',
    })
    assert.deepEqual(s, { max: 4, min: 4, idleTimeoutMs: 0, acquireTimeoutMs: 10000, maxLifetimeMs: 60000 })
    assert.equal(poolSettingsFromEnv({ DB_POOL_MIN: '0' }).min, 0)
    assert.equal(poolSettingsFromEnv({ DB_POOL_ACQUIRE_TIMEOUT_MS: '0' }).acquireTimeoutMs, 10000)
})

test('warmPool opens the missing connections and never throws', async () => {
    let released = 0
    const healthy = { totalCount: 0, async connect() { this.totalCount++; return { release: () => released++ } } }
    assert.equal(await warmPool(healthy, 2), 2)
    assert.equal(released, 2)
    assert.equal(await warmPool(healthy, 2), 0)

    const warnings = []
    const down = { totalCount: 0, async connect() { throw new Error('ECONNREFUSED') } }
    assert.equal(await warmPool(down, 2, { warn: (...args) => warnings.push(args.join(' ')) }), 0)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /0\/2.*ECONNREFUSED/)
})
