process.env.REDIS_URL = process.env.TEST_REDIS_URL || 'redis://localhost:6399'
process.env.METRICS_FLUSH_INTERVAL_MS = '99999999' // disable the automatic timer — this test flushes manually

const Redis = require('ioredis')
const assert = require('node:assert')

async function main() {
    const inspector = new Redis(process.env.REDIS_URL)
    await inspector.flushdb()

    const { recordRequest } = require('./metrics-recorder')
    // flush() isn't exported — drive the test through stopFlushLoop(), which
    // calls it once. That's also the exact path a graceful shutdown takes.
    const { stopFlushLoop } = require('./metrics-recorder')

    const projectA = '11111111-1111-1111-1111-111111111111'
    const projectB = '22222222-2222-2222-2222-222222222222'

    console.log('--- Simulating 500 requests to project A, 10 to project B ---')
    for (let i = 0; i < 500; i++) {
        recordRequest({ projectId: projectA, clientIp: `10.0.0.${i % 50}`, status: i % 20 === 0 ? 500 : 200, elapsedMs: 20 + (i % 100), latencyMs: 20 + (i % 100), bytes: 1200, url: '/' })
    }
    for (let i = 0; i < 10; i++) {
        recordRequest({ projectId: projectB, clientIp: `10.0.1.${i}`, status: 200, elapsedMs: 15, latencyMs: 15, bytes: 800, url: '/' })
    }

    console.log('--- Flushing (via stopFlushLoop, the real shutdown path) ---')
    await stopFlushLoop()

    // ── Assertions ──
    const activeIntervals = await inspector.smembers('metrics:active-intervals')
    assert.strictEqual(activeIntervals.length, 2, `expected 2 active intervals, got ${activeIntervals.length}`)

    const memberA = activeIntervals.find((m) => m.startsWith(projectA))
    const memberB = activeIntervals.find((m) => m.startsWith(projectB))
    assert.ok(memberA, 'project A member missing from active-intervals')
    assert.ok(memberB, 'project B member missing from active-intervals')

    const baseA = `metrics:${memberA}`
    const requestsA = Number(await inspector.get(`${baseA}:requests`))
    assert.strictEqual(requestsA, 500, `expected 500 requests recorded for project A, got ${requestsA}`)

    const status5xxA = Number(await inspector.get(`${baseA}:status:5xx`))
    assert.strictEqual(status5xxA, 25, `expected 25 5xx responses (500/20), got ${status5xxA}`)

    const status2xxA = Number(await inspector.get(`${baseA}:status:2xx`))
    assert.strictEqual(status2xxA, 475, `expected 475 2xx responses, got ${status2xxA}`)

    const visitorsA = await inspector.pfcount(`${baseA}:visitors`)
    // HLL is approximate — allow a small margin around the true 50 unique IPs
    assert.ok(Math.abs(visitorsA - 50) <= 2, `expected ~50 unique visitors (HLL approx), got ${visitorsA}`)

    const bytesA = Number(await inspector.get(`${baseA}:bytes`))
    assert.strictEqual(bytesA, 500 * 1200, `expected ${500 * 1200} bytes, got ${bytesA}`)

    const rtMaxA = Number(await inspector.get(`${baseA}:rt_max`))
    assert.strictEqual(rtMaxA, 119, `expected rt_max 119 (20 + 99), got ${rtMaxA}`) // i%100 maxes at 99 -> 20+99=119

    const ttl = await inspector.ttl(`${baseA}:requests`)
    assert.ok(ttl > 0 && ttl <= 3600, `expected a positive TTL <= 3600s on requests key, got ${ttl}`)

    const baseB = `metrics:${memberB}`
    const requestsB = Number(await inspector.get(`${baseB}:requests`))
    assert.strictEqual(requestsB, 10, `expected 10 requests recorded for project B, got ${requestsB}`)

    console.log('--- Verifying counts ACCUMULATE across a second flush cycle ---')
    // This is what would break if the swap-vs-clear bug were present: a
    // second flush would double-count or wipe the first flush's data.
    for (let i = 0; i < 100; i++) {
        recordRequest({ projectId: projectA, clientIp: `10.0.0.${i % 50}`, status: 200, elapsedMs: 10, latencyMs: 10, bytes: 500, url: '/' })
    }
    await stopFlushLoop()

    const requestsA2 = Number(await inspector.get(`${baseA}:requests`))
    assert.strictEqual(requestsA2, 600, `expected requests to ACCUMULATE to 600 after second flush, got ${requestsA2}`)

    const bytesA2 = Number(await inspector.get(`${baseA}:bytes`))
    assert.strictEqual(bytesA2, 500 * 1200 + 100 * 500, `expected bytes to accumulate correctly, got ${bytesA2}`)

    console.log('--- One delta per flush: the same requests and JSON as delta_matches_the_node_recorder in src/metrics.rs ---')
    const projectC = '33333333-3333-3333-3333-333333333333'
    for (const [status, latencyMs, url] of [
        [200, 3, '/blog/8431?draft=1'],
        [404, 3, '/blog/99'],
        [502, 250, '/'],
        [200, 40_000, '/'],
        [200, 6, '/about'],
    ]) {
        recordRequest({ projectId: projectC, clientIp: '203.0.113.1', status, elapsedMs: latencyMs, latencyMs, bytes: 0, url })
    }
    await stopFlushLoop()
    const deltasOf = async (project) => {
        const member = (await inspector.smembers('metrics:active-intervals')).find((m) => m.startsWith(project))
        return { key: `metrics:${member}:deltas`, deltas: (await inspector.lrange(`metrics:${member}:deltas`, 0, -1)).map(JSON.parse) }
    }
    const c = await deltasOf(projectC)
    assert.deepStrictEqual(c.deltas, [
        {
            v: 1,
            lat: [[2, 2], [5, 1], [16, 1], [30, 1]],
            paths: [['/', 2, 0, 1], ['/blog/:id', 2, 1, 0], ['/about', 1, 0, 0]],
            other: [0, 0, 0],
        },
    ])
    const deltaTtl = await inspector.ttl(c.key)
    assert.ok(deltaTtl > 0 && deltaTtl <= 3600, `expected a TTL on the deltas key, got ${deltaTtl}`)

    console.log('--- Random paths and addresses stay bounded, and no request is lost ---')
    const projectD = '44444444-4444-4444-4444-444444444444'
    for (let i = 0; i < 12_000; i++) {
        recordRequest({ projectId: projectD, clientIp: `v${i}`, status: 404, elapsedMs: 1, latencyMs: 1, bytes: 0, url: `/scan-${i}` })
    }
    await stopFlushLoop()
    const [d] = (await deltasOf(projectD)).deltas
    assert.strictEqual(d.paths.length, 50)
    assert.strictEqual(d.paths.reduce((sum, [, requests]) => sum + requests, 0) + d.other[0], 12_000)

    console.log('\nALL ASSERTIONS PASSED')
    await inspector.quit()
    process.exit(0)
}

main().catch((err) => {
    console.error('TEST FAILED:', err)
    process.exit(1)
})
