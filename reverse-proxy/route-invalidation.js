// Drops in-process (L1) route cache entries as soon as the API switches a
// project's live deployment, instead of serving the old route for up to the
// L1 TTL. The API deletes the Redis (L2) keys first and then publishes
//   {"hosts":["demo-app.singularitydev.xyz","polyglot.com"]}
// on this channel (see api-server's lib/route-cache.ts and
// docs/playbook/proxy-spec-p2.md section 2). The Rust proxy does the same in
// src/invalidation.rs.

const ROUTE_INVALIDATE_CHANNEL = 'route-invalidate'

/** The lowercase hostnames in a message, or null if it is malformed. */
function parseInvalidation(message) {
    let payload
    try {
        payload = JSON.parse(message)
    } catch {
        return null
    }
    if (!payload || !Array.isArray(payload.hosts)) return null
    const hosts = payload.hosts.filter((host) => typeof host === 'string' && host.length > 0)
    return hosts.length > 0 ? hosts.map((host) => host.toLowerCase()) : null
}

/**
 * Removes the listed hosts from an L1 Map. Keys are compared
 * case-insensitively, so this also works for a cache keyed by the Host
 * header as received.
 */
function deleteHosts(l1Cache, hosts) {
    const wanted = new Set(hosts)
    for (const key of l1Cache.keys()) {
        if (wanted.has(key.toLowerCase())) l1Cache.delete(key)
    }
}

/**
 * Subscribes an ioredis client (it must be a connection of its own: a
 * subscribed connection cannot run other commands) and calls onHosts for
 * every valid message. ioredis reconnects and re-subscribes by itself; a
 * message missed while disconnected only means stale until the L1 TTL.
 */
function subscribeRouteInvalidation(subscriber, onHosts) {
    subscriber.on('message', (channel, message) => {
        if (channel !== ROUTE_INVALIDATE_CHANNEL) return
        const hosts = parseInvalidation(message)
        if (hosts) onHosts(hosts)
    })
    return Promise.resolve(subscriber.subscribe(ROUTE_INVALIDATE_CHANNEL)).catch((err) => {
        console.error('[route-invalidate] subscribe failed:', err.message)
    })
}

module.exports = { ROUTE_INVALIDATE_CHANNEL, parseInvalidation, deleteHosts, subscribeRouteInvalidation }
