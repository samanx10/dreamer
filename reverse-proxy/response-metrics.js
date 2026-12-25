/**
 * Measures each proxied response and hands the result to `record` once the
 * response is over. src/proxy.rs does the same with a guard on the stream.
 *
 * - `latencyMs` stops when the response headers arrive: how fast the site
 *   answers, not how fast the visitor downloads or how long a stream is open.
 * - `bytes` counts the body as it passes, so chunked and streamed responses
 *   (no Content-Length) are measured, and a HEAD request's Content-Length
 *   isn't mistaken for traffic.
 *
 * @param {import('http-proxy')} proxy
 * @param {(sample: { projectId: string, clientIp: string, status: number, elapsedMs: number, latencyMs: number, bytes: number, url: string }) => void} record
 * @returns {(req: import('express').Request, res: import('express').Response, projectId: string) => void}
 */
function createResponseObserver(proxy, record) {
    const observed = new WeakMap() // request -> { headersAt, bytes }

    // http-proxy pipes the response in the same tick as this event, so the
    // extra 'data' listener misses nothing and pipe still sets the pace.
    proxy.on('proxyRes', (proxyRes, req) => {
        const seen = observed.get(req)
        if (!seen) return
        seen.headersAt = process.hrtime.bigint()
        proxyRes.on('data', (chunk) => {
            seen.bytes += chunk.length
        })
    })

    return function observe(req, res, projectId) {
        const startedAt = process.hrtime.bigint()
        const elapsed = (at) => Number(at - startedAt) / 1_000_000
        // Read now: the SPA rewrite changes req.url, and a closed socket has no address.
        const clientIp = req.ip
        const url = req.url
        const seen = { headersAt: null, bytes: 0 }
        observed.set(req, seen)

        // 'close' and not 'finish', which never fires when the client leaves part-way.
        res.once('close', () => {
            // The client left before there was any response: nothing to report.
            if (seen.headersAt === null && !res.writableFinished) return
            const closedAt = process.hrtime.bigint()
            record({
                projectId,
                clientIp,
                status: res.statusCode,
                elapsedMs: elapsed(closedAt),
                latencyMs: elapsed(seen.headersAt ?? closedAt),
                bytes: seen.bytes,
                url,
            })
        })
    }
}

module.exports = { createResponseObserver }
