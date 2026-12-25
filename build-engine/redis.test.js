const test = require('node:test')
const assert = require('node:assert/strict')

// Swap ioredis for a recorder before redis.js loads, so no real connection is made.
const calls = []
class FakeRedis {
    publish(...args) { calls.push(['publish', ...args]); return Promise.resolve(1) }
    xadd(...args) { calls.push(['xadd', ...args]); return Promise.resolve('1-0') }
}
require.cache[require.resolve('ioredis')] = { exports: FakeRedis }
process.env.DEPLOYMENT_ID = 'dep-123'
const { publishLog, publishStatus, publishCommitInfo, publishImageReady } = require('./redis')

test.beforeEach(() => { calls.length = 0 })

// Shape api-server's log-relay.ts parses: deploymentId + payload, MAXLEN ~ 100000.
function assertStreamEntry(call, expectedEvent) {
    const [cmd, key, maxlen, approx, limit, id, f1, deploymentId, f2, payload] = call
    assert.equal(cmd, 'xadd')
    assert.equal(key, 'deployment-events-stream')
    assert.deepEqual([maxlen, approx, limit, id], ['MAXLEN', '~', 100000, '*'])
    assert.deepEqual([f1, deploymentId, f2], ['deploymentId', 'dep-123', 'payload'])
    assert.deepEqual(JSON.parse(payload), expectedEvent)
}

test('status goes to the durable stream only, never PUBLISH', async () => {
    await publishStatus('FAILED', { errorCode: 'CLONE_FAILED', errorStep: 'clone' })
    assert.equal(calls.length, 1)
    assertStreamEntry(calls[0], { type: 'status', status: 'FAILED', errorCode: 'CLONE_FAILED', errorStep: 'clone' })
})

test('commit_info and image_ready go to the durable stream', async () => {
    await publishCommitInfo({ commitHash: 'abc1234' })
    await publishImageReady({ url: 'https://x.example' })
    assert.equal(calls.length, 2)
    assertStreamEntry(calls[0], { type: 'commit_info', commitHash: 'abc1234' })
    assertStreamEntry(calls[1], { type: 'image_ready', url: 'https://x.example' })
})

test('log lines stay on Pub/Sub', () => {
    publishLog('hello')
    assert.equal(calls.length, 1)
    const [cmd, channel, raw] = calls[0]
    assert.deepEqual([cmd, channel], ['publish', 'deployment:dep-123'])
    const { lineId, seq, ...line } = JSON.parse(raw)
    assert.deepEqual(line, { type: 'log', level: 'INFO', message: 'hello', source: 'build' })
    assert.match(lineId, /^[0-9a-f]{12}-\d+$/)
    assert.equal(lineId.split('-')[1], String(seq))
})

test('identical log lines get different ids and increasing positions', () => {
    publishLog('same')
    publishLog('same', 'WARN')
    const [a, b] = calls.map((c) => JSON.parse(c[2]))
    assert.notEqual(a.lineId, b.lineId)
    assert.equal(b.seq, a.seq + 1)
})
