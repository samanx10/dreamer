const assert = require('node:assert/strict')
const { once } = require('node:events')
const http = require('node:http')
const test = require('node:test')
const express = require('express')
const httpProxy = require('http-proxy')
const { createResponseObserver } = require('./response-metrics')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function listen(server) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return `http://127.0.0.1:${server.address().port}`
}

/** An upstream, the proxy in front of it, and the samples it records. */
async function setup(t, handler) {
    const upstream = http.createServer(handler)
    const target = await listen(upstream)
    const samples = []
    const proxy = httpProxy.createProxy()
    proxy.on('error', (_err, _req, res) => {
        if (!res.headersSent) res.writeHead(502)
        res.end('Bad gateway')
    })
    const observe = createResponseObserver(proxy, (sample) => samples.push(sample))
    const app = express()
    app.use((req, res) => {
        observe(req, res, 'project')
        const down = req.url === '/down'
        req.url = '/rewritten'
        proxy.web(req, res, { target: down ? 'http://127.0.0.1:1' : target })
    })
    const edge = http.createServer(app)
    const url = await listen(edge)
    t.after(() => {
        for (const server of [edge, upstream]) {
            server.closeAllConnections()
            server.close()
        }
        proxy.close()
    })
    return { url, samples }
}

test('counts the body of a chunked response and keeps the original URL', async (t) => {
    const { url, samples } = await setup(t, (_req, res) => {
        res.write('a'.repeat(3_000))
        res.end('b'.repeat(2_000))
    })
    const response = await fetch(`${url}/orders?id=7`)
    assert.equal(response.headers.get('content-length'), null)
    assert.equal((await response.text()).length, 5_000)
    await wait(20)
    assert.equal(samples.length, 1)
    assert.equal(samples[0].bytes, 5_000)
    assert.equal(samples[0].status, 200)
    assert.equal(samples[0].url, '/orders?id=7')
})

test('latency ends at the headers, response time at the last byte', async (t) => {
    const { url, samples } = await setup(t, (_req, res) => {
        setTimeout(() => {
            res.flushHeaders()
            setTimeout(() => res.end('done'), 200)
        }, 60)
    })
    await (await fetch(url)).text()
    await wait(20)
    assert.ok(samples[0].latencyMs >= 55 && samples[0].latencyMs < 180, `latency ${samples[0].latencyMs}`)
    assert.ok(samples[0].elapsedMs >= 250, `elapsed ${samples[0].elapsedMs}`)
})

test("a HEAD request transfers no body, whatever Content-Length says", async (t) => {
    const { url, samples } = await setup(t, (_req, res) => {
        res.setHeader('content-length', 9_000)
        res.end()
    })
    const response = await fetch(url, { method: 'HEAD' })
    assert.equal(response.headers.get('content-length'), '9000')
    await wait(20)
    assert.equal(samples[0].bytes, 0)
})

test('an unreachable upstream is one 502 without bytes', async (t) => {
    const { url, samples } = await setup(t, () => undefined)
    assert.equal((await fetch(`${url}/down`)).status, 502)
    await wait(20)
    assert.equal(samples.length, 1)
    assert.equal(samples[0].status, 502)
    assert.equal(samples[0].bytes, 0)
})

test('a client that leaves is recorded only once a response had started', async (t) => {
    const { url, samples } = await setup(t, (req, res) => {
        if (req.headers['x-start']) {
            res.write('x'.repeat(1_000)) // never ends
        }
    })
    const never = new AbortController()
    const unanswered = fetch(url, { signal: never.signal }).catch(() => undefined)
    await wait(50)
    never.abort()
    await unanswered
    await wait(50)
    assert.deepEqual(samples, [])

    const partWay = new AbortController()
    const response = await fetch(url, { signal: partWay.signal, headers: { 'x-start': '1' } })
    await response.body.getReader().read()
    partWay.abort()
    await wait(50)
    assert.equal(samples.length, 1)
    assert.equal(samples[0].status, 200)
    assert.equal(samples[0].bytes, 1_000)
})
