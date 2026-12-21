const http = require('node:http')
const https = require('node:https')

// Upstream connection reuse. Without an `agent`, http-proxy uses
// `agent: false` and adds `Connection: close` to every upstream request,
// so each proxied request opened a new TCP connection to MinIO or to the
// app container (plus a TLS handshake for any https upstream). Under load that also ran the
// host out of ephemeral ports (EADDRNOTAVAIL -> 502). One keep-alive agent
// per scheme, shared by every route, pools connections per upstream host.
//
// The Rust proxy reads the same env vars for its reqwest pool (see
// src/upstream.rs). Keep the names and defaults in sync.
const DEFAULTS = Object.freeze({
    UPSTREAM_KEEPALIVE: true,
    // Concurrent sockets per upstream host (and idle sockets kept per host).
    UPSTREAM_MAX_SOCKETS: 256,
    // Idle pooled sockets are closed after this long. Kept well below the
    // idle-close of MinIO and of typical app servers (Node's default
    // keep-alive timeout is 5 s for http.Server, more for most frameworks
    // behind a reverse proxy) so a request is rarely written to a socket
    // the upstream is closing at that moment.
    UPSTREAM_IDLE_TIMEOUT_MS: 15_000,
})

function positiveInt(env, name, fallback) {
    const value = Number.parseInt(env[name] ?? '', 10)
    return Number.isFinite(value) && value > 0 ? value : fallback
}

function upstreamAgentOptions(env = process.env) {
    const maxSockets = positiveInt(env, 'UPSTREAM_MAX_SOCKETS', DEFAULTS.UPSTREAM_MAX_SOCKETS)
    return {
        keepAlive: env.UPSTREAM_KEEPALIVE !== 'false',
        maxSockets,
        maxFreeSockets: maxSockets,
        // For an http.Agent, `timeout` is the idle timeout of a pooled
        // socket: Node destroys a FREE socket when it fires. It does not
        // abort an in-flight request (that would be http-proxy's
        // `proxyTimeout`, which neither proxy sets).
        timeout: positiveInt(env, 'UPSTREAM_IDLE_TIMEOUT_MS', DEFAULTS.UPSTREAM_IDLE_TIMEOUT_MS),
        // Reuse the most recently used socket first, so surplus sockets
        // after a burst go idle and get closed instead of all staying warm.
        scheduling: 'lifo',
    }
}

function createUpstreamAgents(env = process.env) {
    const options = upstreamAgentOptions(env)
    return { http: new http.Agent(options), https: new https.Agent(options) }
}

// STATIC routes go to BASE_PATH (MinIO, http://minio:9000/... by default)
// and DYNAMIC routes to their own app container URL
// (http://dreamer-app-<slug>:3000), so the agent is picked per request from
// the target URL, never once from BASE_PATH: an operator may point BASE_PATH
// at an https object store. TLS SNI needs no option there: with
// changeOrigin the outgoing Host header is the target host, and https.Agent
// derives `servername` from it. The agent's pool key includes host and
// port, so MinIO and each app container get their own sockets.
function agentFor(target, agents) {
    return new URL(target).protocol === 'https:' ? agents.https : agents.http
}

// nginx forwards every request with `Connection: upgrade` (see
// nginx/templates/dreamer.conf.template), and a client may send
// `Connection: close`. http-proxy copies both to the upstream request once
// an agent is set, which would make MinIO or the app see a bogus upgrade or close a pooled
// socket after one use. Connection is hop-by-hop (RFC 9110 7.6.1): drop it,
// the headers it names, and keep-alive/proxy-connection, then state our own
// choice for this hop. (It is set explicitly because Node stops adding its
// automatic Connection header once removeHeader('connection') is called.)
// The Rust proxy strips the same headers. Real upgrade requests (an
// `Upgrade` header) are left untouched.
function stripHopByHopHeaders(proxyReq, req) {
    if (req.headers.upgrade) return
    const connection = proxyReq.getHeader('connection')
    if (connection) {
        for (const token of String(connection).split(',')) {
            const name = token.trim().toLowerCase()
            if (name) proxyReq.removeHeader(name)
        }
    }
    proxyReq.removeHeader('keep-alive')
    proxyReq.removeHeader('proxy-connection')
    proxyReq.setHeader('connection', proxyReq.agent && proxyReq.agent.keepAlive ? 'keep-alive' : 'close')
}

module.exports = { DEFAULTS, upstreamAgentOptions, createUpstreamAgents, agentFor, stripHopByHopHeaders }
