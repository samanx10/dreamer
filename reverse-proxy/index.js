const express = require('express')
const httpProxy = require('http-proxy')
const { resolveRoute, startPoolWarmer, startRouteInvalidation } = require('./deployment-lookup')
const { recordRequest, startFlushLoop, stopFlushLoop } = require('./metrics-recorder')
const { rewriteStaticUrl } = require('./spa-rewrite')
const { staticTarget } = require('./static-target')
const { createUpstreamAgents, agentFor, stripHopByHopHeaders } = require('./upstream-agents')
const app = express()

const PORT = process.env.PORT || 9000
const BASE_PATH = process.env.BASE_PATH
const BASE_DOMAIN = process.env.BASE_DOMAIN || 'singularitydev.xyz'

const proxy = httpProxy.createProxy()

// Keep-alive upstream connections (UPSTREAM_* env vars) — see
// upstream-agents.js for why and for the header handling below.
const upstreamAgents = createUpstreamAgents()
proxy.on('proxyReq', stripHopByHopHeaders)

// Exactly one hop of trust (nginx) so req.ip resolves to the real client
// address instead of the proxy's.
app.set('trust proxy', 1)

app.use(async (req, res) => {
    const hostname = req.hostname // "myapp.singularitydev.xyz" OR a custom domain like "polyglot.com"

    let route
    try {
        route = await resolveRoute(hostname, BASE_DOMAIN)
    } catch (err) {
        console.error(`[resolveRoute] lookup failed for "${hostname}":`, err)
        res.status(502).send('Routing lookup failed')
        return
    }

    if (!route) {
        // No project/custom-domain with this hostname, or no RUNNING
        // deployment behind it — a legitimate 404, not an error.
        res.status(404).send('No deployment found for this domain')
        return
    }

    // Recorded on 'finish' so statusCode/bytes reflect what the client
    // actually received. Never awaited — a metrics failure must never
    // affect the proxied response.
    const requestStartedAt = process.hrtime.bigint()
    res.once('finish', () => {
        const responseTimeMs = Number(process.hrtime.bigint() - requestStartedAt) / 1_000_000
        const bytesTransferred = Number(res.getHeader('content-length')) || 0
        recordRequest(route.projectId, req.ip, res.statusCode, responseTimeMs, bytesTransferred)
    })

    if (route.type === 'DYNAMIC') {
        if (!route.appUrl) {
            // RUNNING is only ever set AFTER appUrl is persisted — this
            // defends against a half-migrated row rather than proxying to
            // `undefined`.
            res.status(502).send('Deployment is misconfigured (no app container URL)')
            return
        }

        proxy.web(req, res, {
            target: route.appUrl,
            changeOrigin: true,
            agent: agentFor(route.appUrl, upstreamAgents),
        })
        return
    }

    // Keyed by route.slug, never hostname — a custom domain's hostname has
    // no relationship to the project slug at all. Each deployment has its own
    // folder (route.outputPrefix, "__outputs/{slug}/{deploymentId}/"); rows
    // from before that keep "__outputs/{slug}/" and resolve to the old
    // target. See static-target.js.
    const resolvesTo = staticTarget(BASE_PATH, route.slug, route.outputPrefix)
    req.url = rewriteStaticUrl(req.method, req.url)
    proxy.web(req, res, { target: resolvesTo, changeOrigin: true, agent: agentFor(resolvesTo, upstreamAgents) })
})

proxy.on('error', (err, _req, res) => {
    console.error('[proxy error]', err)
    if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain' })
    }
    res.end('Bad gateway')
})

app.listen(PORT, () => {
    console.log(`Reverse Proxy Server running on port ${PORT}`)
    startFlushLoop()
    // Opens DB_POOL_MIN Postgres connections in the background so the first
    // route lookup doesn't pay connection setup. Never blocks or fails startup.
    startPoolWarmer()
    // Drops L1 route entries when the API switches a project's live
    // deployment (Redis channel `route-invalidate`).
    startRouteInvalidation()
})

// Graceful shutdown gets one last metrics flush; a hard kill -9 still loses
// whatever was buffered (accepted — observability data, not billing-critical).
async function shutdown(signal) {
    console.log(`Received ${signal}, flushing metrics and shutting down`)
    await stopFlushLoop()
    process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
