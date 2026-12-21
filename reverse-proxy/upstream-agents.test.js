const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const https = require('node:https')
const httpProxy = require('http-proxy')
const { upstreamAgentOptions, createUpstreamAgents, agentFor, stripHopByHopHeaders } = require('./upstream-agents')

function listen(server) {
    return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
}

function close(server) {
    return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
}

function request(port, headers) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: '/', headers, agent: false }, (res) => {
            let body = ''
            res.setEncoding('utf8')
            res.on('data', (chunk) => { body += chunk })
            res.on('end', () => resolve(JSON.parse(body)))
        })
        req.on('error', reject)
        req.end()
    })
}

test('the agent is chosen per target scheme: https for an https object store, http for MinIO and app containers', () => {
    const agents = createUpstreamAgents({})
    assert.ok(agents.https instanceof https.Agent)
    assert.ok(agents.http instanceof http.Agent && !(agents.http instanceof https.Agent))
    assert.equal(agentFor('https://objects.example.com/dreamer-outputs/__outputs/app', agents), agents.https)
    assert.equal(agentFor('http://minio:9000/dreamer-outputs/__outputs/app', agents), agents.http)
    assert.equal(agentFor('http://dreamer-app-app:3000', agents), agents.http)
    assert.equal(agentFor('http://127.0.0.1:9300/app', agents), agents.http)
    for (const agent of [agents.http, agents.https]) {
        assert.equal(agent.keepAlive, true)
        assert.equal(agent.maxSockets, 256)
        agent.destroy()
    }
})

test('agent options read UPSTREAM_* env vars and fall back to defaults', () => {
    assert.deepEqual(upstreamAgentOptions({}), {
        keepAlive: true, maxSockets: 256, maxFreeSockets: 256, timeout: 15000, scheduling: 'lifo',
    })
    const custom = upstreamAgentOptions({
        UPSTREAM_KEEPALIVE: 'false', UPSTREAM_MAX_SOCKETS: '64', UPSTREAM_IDLE_TIMEOUT_MS: '4000',
    })
    assert.equal(custom.keepAlive, false)
    assert.equal(custom.maxSockets, 64)
    assert.equal(custom.timeout, 4000)
    assert.equal(upstreamAgentOptions({ UPSTREAM_MAX_SOCKETS: 'abc' }).maxSockets, 256)
})

test('requests reuse one upstream connection and hop-by-hop headers are not forwarded', async () => {
    const sockets = new Set()
    const upstream = http.createServer((req, res) => {
        sockets.add(req.socket)
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ headers: req.headers }))
    })
    await listen(upstream)
    const agents = createUpstreamAgents({})
    const proxy = httpProxy.createProxy()
    proxy.on('proxyReq', stripHopByHopHeaders)
    const target = `http://127.0.0.1:${upstream.address().port}`
    const edge = http.createServer((req, res) => {
        proxy.web(req, res, { target, changeOrigin: true, agent: agentFor(target, agents) })
    })
    await listen(edge)
    try {
        const port = edge.address().port
        // nginx's `Connection: upgrade`, a client's `Connection: close`, and
        // a header named in Connection must not reach the upstream.
        const seen = []
        seen.push(await request(port, { connection: 'upgrade' }))
        seen.push(await request(port, { connection: 'close' }))
        seen.push(await request(port, { connection: 'keep-alive, x-hop', 'x-hop': 'secret', 'keep-alive': 'timeout=5' }))
        for (let i = 0; i < 3; i++) seen.push(await request(port, {}))
        for (const { headers } of seen) {
            assert.equal(headers.connection, 'keep-alive')
            assert.equal(headers['x-hop'], undefined)
            assert.equal(headers['keep-alive'], undefined)
            assert.equal(headers.host, `127.0.0.1:${upstream.address().port}`)
        }
        assert.equal(sockets.size, 1, 'all six requests should share one pooled upstream socket')
    } finally {
        await close(edge)
        agents.http.destroy()
        agents.https.destroy()
        await close(upstream)
        proxy.close()
    }
})
