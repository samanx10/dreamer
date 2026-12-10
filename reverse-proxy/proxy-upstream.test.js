const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const express = require('express')
const httpProxy = require('http-proxy')
const { rewriteStaticUrl } = require('./spa-rewrite')

function listen(server) {
    return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
}

function close(server) {
    return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
}

test('static rewrite reaches the correct upstream path while dynamic URLs stay intact', async () => {
    const upstream = http.createServer((req, res) => {
        res.end(req.url)
    })
    await listen(upstream)

    const app = express()
    const proxy = httpProxy.createProxy()
    const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`
    app.use((req, res) => {
        if (req.headers['x-route-type'] === 'dynamic') {
            proxy.web(req, res, { target: upstreamUrl })
            return
        }

        req.url = rewriteStaticUrl(req.method, req.url)
        proxy.web(req, res, { target: `${upstreamUrl}/__outputs/slug` })
    })
    const edge = http.createServer(app)
    await listen(edge)

    try {
        const base = `http://127.0.0.1:${edge.address().port}`
        const staticResponse = await fetch(`${base}/dashboard?utm=x`)
        assert.equal(await staticResponse.text(), '/__outputs/slug/index.html?utm=x')

        const assetResponse = await fetch(`${base}/assets/app.js?v=2`)
        assert.equal(await assetResponse.text(), '/__outputs/slug/assets/app.js?v=2')

        const dynamicResponse = await fetch(`${base}/dashboard?utm=x`, {
            headers: { 'x-route-type': 'dynamic' },
        })
        assert.equal(await dynamicResponse.text(), '/dashboard?utm=x')
    } finally {
        await close(edge)
        await close(upstream)
        proxy.close()
    }
})
