const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouteResolver } = require('./route-resolver')

const ROUTE = { projectId: 'p1', deploymentId: 'd1', slug: 'app', type: 'STATIC', outputPrefix: null, appUrl: null }

function fakes({ redisValue = null, rows = [ROUTE], queryError, queryDelayMs = 20 } = {}) {
    const calls = { get: [], set: [], query: [] }
    const cache = {
        async get(key) { calls.get.push(key); return redisValue },
        async set(...args) { calls.set.push(args); return 'OK' },
    }
    const pool = {
        async query(sql, params) {
            calls.query.push(params)
            await new Promise((resolve) => setTimeout(resolve, queryDelayMs))
            if (queryError) throw queryError
            return { rows }
        },
    }
    return { cache, pool, calls }
}

test('concurrent misses for one hostname share one Redis GET and one Postgres query', async () => {
    const { cache, pool, calls } = fakes()
    const resolver = createRouteResolver({ pool, cache })
    const results = await Promise.all(
        Array.from({ length: 50 }, () => resolver.resolveRoute('app.example.com', 'example.com'))
    )
    assert.equal(calls.get.length, 1)
    assert.equal(calls.query.length, 1)
    assert.deepEqual(calls.query[0], ['app'])
    assert.ok(results.every((route) => route === results[0]))
    assert.deepEqual(results[0], ROUTE)
    assert.equal(resolver.inFlightCount(), 0)
})

test('different hostnames are looked up independently', async () => {
    const { cache, pool, calls } = fakes()
    const resolver = createRouteResolver({ pool, cache })
    await Promise.all([
        resolver.resolveRoute('a.example.com', 'example.com'),
        resolver.resolveRoute('b.example.com', 'example.com'),
        resolver.resolveRoute('custom.test', 'example.com'),
    ])
    assert.equal(calls.query.length, 3)
    assert.deepEqual(calls.query.map((p) => p[0]).sort(), ['a', 'b', 'custom.test'])
})

test('a failed lookup rejects every waiter, is not cached, and the next request retries', async () => {
    const error = new Error('connection terminated')
    const { cache, pool, calls } = fakes({ queryError: error })
    const resolver = createRouteResolver({ pool, cache })
    const outcomes = await Promise.allSettled(
        Array.from({ length: 10 }, () => resolver.resolveRoute('app.example.com', 'example.com'))
    )
    assert.ok(outcomes.every((o) => o.status === 'rejected' && o.reason === error))
    assert.equal(calls.query.length, 1)
    assert.equal(calls.set.length, 0)
    assert.equal(resolver.inFlightCount(), 0)

    await assert.rejects(resolver.resolveRoute('app.example.com', 'example.com'), error)
    assert.equal(calls.query.length, 2)
})

test('a lookup that started after the previous one settled is a new lookup', async () => {
    const { cache, pool, calls } = fakes()
    const resolver = createRouteResolver({ pool, cache, l1TtlMs: 0 })
    await resolver.resolveRoute('app.example.com', 'example.com')
    await resolver.resolveRoute('app.example.com', 'example.com')
    assert.equal(calls.query.length, 2)
})

test('negative cache: a miss is stored as "null" for 30 s and served from L1 and Redis', async () => {
    const { cache, pool, calls } = fakes({ rows: [] })
    const resolver = createRouteResolver({ pool, cache })
    assert.equal(await resolver.resolveRoute('nope.example.com', 'example.com'), null)
    assert.deepEqual(calls.set, [['route:nope.example.com', 'null', 'EX', 30]])
    assert.equal(await resolver.resolveRoute('nope.example.com', 'example.com'), null)
    assert.equal(calls.query.length, 1)

    const fromRedis = fakes({ redisValue: 'null' })
    const second = createRouteResolver({ pool: fromRedis.pool, cache: fromRedis.cache })
    assert.equal(await second.resolveRoute('nope.example.com', 'example.com'), null)
    assert.equal(fromRedis.calls.query.length, 0)
})

test('a Redis hit skips Postgres and hostnames are matched case-insensitively', async () => {
    const { cache, pool, calls } = fakes({ redisValue: JSON.stringify(ROUTE) })
    const resolver = createRouteResolver({ pool, cache })
    const [a, b] = await Promise.all([
        resolver.resolveRoute('App.Example.com', 'example.com'),
        resolver.resolveRoute('app.example.com', 'example.com'),
    ])
    assert.deepEqual(a, ROUTE)
    assert.equal(a, b)
    assert.deepEqual(calls.get, ['route:app.example.com'])
    assert.equal(calls.query.length, 0)
})

test('invalidateHosts drops exactly the listed hosts from L1', async () => {
    const { cache, pool, calls } = fakes({ queryDelayMs: 0 })
    const resolver = createRouteResolver({ pool, cache })
    await resolver.resolveRoute('app.example.com', 'example.com')
    await resolver.resolveRoute('custom.test', 'example.com')
    await resolver.resolveRoute('other.example.com', 'example.com')
    assert.equal(calls.get.length, 3)

    resolver.invalidateHosts(['app.example.com', 'custom.test'])
    await resolver.resolveRoute('App.Example.com', 'example.com')
    await resolver.resolveRoute('custom.test', 'example.com')
    await resolver.resolveRoute('other.example.com', 'example.com')
    assert.deepEqual(calls.get.slice(3), ['route:app.example.com', 'route:custom.test'])
})

test('a lookup running when an invalidation arrives answers its waiters but caches nothing', async () => {
    const { cache, pool, calls } = fakes({ queryDelayMs: 30 })
    const resolver = createRouteResolver({ pool, cache })
    const pending = resolver.resolveRoute('app.example.com', 'example.com')
    await new Promise((resolve) => setTimeout(resolve, 5))
    resolver.invalidateHosts(['app.example.com'])
    assert.deepEqual(await pending, ROUTE)
    assert.equal(calls.set.length, 0)

    await resolver.resolveRoute('app.example.com', 'example.com')
    assert.equal(calls.query.length, 2)
    assert.equal(calls.set.length, 1)
})
