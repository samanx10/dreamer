const assert = require('node:assert/strict')
const test = require('node:test')
const http = require('node:http')
const httpProxy = require('http-proxy')
const { staticOutputPath, staticTarget } = require('./static-target')
const { rewriteStaticUrl } = require('./spa-rewrite')

const BASE = 'https://bucket.s3.ap-south-1.amazonaws.com/__outputs'
const DEPLOYMENT = '6f1c2b1e-9a3d-4c55-8e21-0b7f4d2a9c10'

test('a per-deployment prefix serves that deployment folder', () => {
    assert.equal(staticOutputPath('demo-app', `__outputs/demo-app/${DEPLOYMENT}/`), `demo-app/${DEPLOYMENT}`)
    assert.equal(staticTarget(BASE, 'demo-app', `__outputs/demo-app/${DEPLOYMENT}/`), `${BASE}/demo-app/${DEPLOYMENT}`)
    assert.equal(staticOutputPath('demo-app', `__outputs/demo-app/${DEPLOYMENT}`), `demo-app/${DEPLOYMENT}`)
})

test('a legacy prefix resolves to exactly the old slug target', () => {
    assert.equal(staticTarget(BASE, 'demo-app', '__outputs/demo-app/'), `${BASE}/demo-app`)
})

test('a missing prefix falls back to the slug', () => {
    for (const prefix of [null, undefined, '']) {
        assert.equal(staticTarget(BASE, 'demo-app', prefix), `${BASE}/demo-app`)
    }
})

test('a prefix outside this project falls back to the slug', () => {
    for (const prefix of [
        `__outputs/other-app/${DEPLOYMENT}/`,
        `__outputs/demo-app-2/${DEPLOYMENT}/`,
        '__outputs/demo-app',
        `demo-app/${DEPLOYMENT}/`,
        `__outputs/demo-app/../other-app/`,
        `__outputs/demo-app/./x/`,
        `__outputs/demo-app//x/`,
        `__outputs/demo-app/x?y/`,
        `__outputs/demo-app/x%2F/`,
    ]) {
        assert.equal(staticOutputPath('demo-app', prefix), 'demo-app', prefix)
    }
})

test('the SPA rewrite and Cache-Control from S3 pass through unchanged', async () => {
    const upstream = http.createServer((req, res) => {
        const immutable = req.url.includes('/assets/')
        res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
        res.end(req.url)
    })
    await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
    const proxy = httpProxy.createProxy()
    const target = staticTarget(`http://127.0.0.1:${upstream.address().port}/__outputs`, 'demo-app', `__outputs/demo-app/${DEPLOYMENT}/`)
    const edge = http.createServer((req, res) => {
        req.url = rewriteStaticUrl(req.method, req.url)
        proxy.web(req, res, { target, changeOrigin: true })
    })
    await new Promise((resolve) => edge.listen(0, '127.0.0.1', resolve))
    try {
        const base = `http://127.0.0.1:${edge.address().port}`
        const page = await fetch(`${base}/dashboard?utm=x`)
        assert.equal(await page.text(), `/__outputs/demo-app/${DEPLOYMENT}/index.html?utm=x`)
        assert.equal(page.headers.get('cache-control'), 'no-cache')
        const asset = await fetch(`${base}/assets/app.123.js`)
        assert.equal(await asset.text(), `/__outputs/demo-app/${DEPLOYMENT}/assets/app.123.js`)
        assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable')
    } finally {
        edge.close()
        edge.closeAllConnections()
        upstream.close()
        upstream.closeAllConnections()
        proxy.close()
    }
})
