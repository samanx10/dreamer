// Route lookup logic with no connections of its own: deployment-lookup.js
// passes in the real pg Pool and Redis client, tests pass in fakes.

const { deleteHosts } = require('./route-invalidation')

const CACHE_TTL_SECONDS = 30
const CACHE_KEY_PREFIX = 'route:'

/**
 * L1: plain in-process cache checked BEFORE Redis (L2). Exists purely to
 * absorb bursts to the same hostname within a few seconds, so a hot
 * project doesn't cost one Redis command PER REQUEST forever. Deliberately
 * much shorter TTL than the Redis layer, which stays the source of truth
 * (and is actively invalidated by api-server's invalidateRouteCache plus the
 * route-invalidate pub/sub message).
 *
 * Keyed by FULL hostname, lowercased: custom domains work through the same
 * cache with no separate code path ("polyglot.com" is just another key).
 *
 * Trade-off: without an invalidate message, a newly-RUNNING deployment may
 * take up to an extra L1_TTL_MS (~5s) to become visible on this process, on
 * top of the 30s Redis TTL.
 */
const L1_TTL_MS = 5_000
const L1_MAX_ENTRIES = 10_000 // bounds memory under hostname-scanning/abuse traffic — see setInL1's own comment

const SLUG_QUERY = `SELECT p.id AS "projectId", d.id AS "deploymentId", p.slug AS "slug",
                      d.type AS "type", d."outputPrefix" AS "outputPrefix", d."appUrl" AS "appUrl"
               FROM "Project" p
               JOIN "Deployment" d ON d.id = p."activeDeploymentId"
               WHERE p.slug = $1 AND p."deletedAt" IS NULL`

const CUSTOM_DOMAIN_QUERY = `SELECT p.id AS "projectId", d.id AS "deploymentId", p.slug AS "slug",
                      d.type AS "type", d."outputPrefix" AS "outputPrefix", d."appUrl" AS "appUrl"
               FROM "CustomDomain" cd
               JOIN "Project" p ON p.id = cd."projectId"
               JOIN "Deployment" d ON d.id = p."activeDeploymentId"
               WHERE cd.domain = $1 AND cd.verified = true AND p."deletedAt" IS NULL`

function createRouteResolver({ pool, cache, l1TtlMs = L1_TTL_MS, l1MaxEntries = L1_MAX_ENTRIES }) {
    const l1Cache = new Map() // hostname -> { value, expiresAt }

    // Single-flight: hostname -> promise of the Redis + Postgres lookup
    // that is currently running for it. When L1 expires (every 5 s per
    // hot hostname) or Redis expires (every 30 s), every request arriving
    // before the first lookup finishes used to start its own Redis GET
    // and, on a Redis miss, its own Postgres query. With 50 concurrent
    // requests that meant 50 queries queued on a 10-connection pool and
    // multi-second latency spikes. Now they all await the one lookup.
    // The entry is removed once it settles, success or failure, so a
    // failed lookup is not cached and the next request retries. The Rust
    // proxy gets the same behaviour from moka's try_get_with.
    const inFlight = new Map()

    // Bumped by every route-invalidate message. A lookup that was already
    // running when one arrived may have read the old route, so it answers
    // its own waiters but caches nothing (neither L1 nor Redis).
    let invalidations = 0

    function getFromL1(hostname) {
        const entry = l1Cache.get(hostname)
        if (!entry) return undefined
        if (Date.now() >= entry.expiresAt) {
            l1Cache.delete(hostname)
            return undefined
        }
        return entry.value
    }

    function setInL1(hostname, value) {
        // Simple size cap: if we're at capacity and this is a genuinely new
        // key, evict the oldest entry (Map iteration order is insertion
        // order, so the first key is the oldest) rather than let a burst of
        // requests to many distinct never-seen-before hostnames (typo'd
        // domains, scanning bots) grow this unboundedly. Not a real LRU —
        // doesn't need to be, this is a 5-second cache; approximate eviction
        // under a pathological load is a fine trade for staying a single
        // Map with no extra dependency.
        if (l1Cache.size >= l1MaxEntries && !l1Cache.has(hostname)) {
            const oldestKey = l1Cache.keys().next().value
            l1Cache.delete(oldestKey)
        }
        l1Cache.set(hostname, { value, expiresAt: Date.now() + l1TtlMs })
    }

    async function lookup(hostname, baseDomain) {
        const cacheKey = `${CACHE_KEY_PREFIX}${hostname}`
        const startedAt = invalidations

        const cached = await cache.get(cacheKey)
        if (cached !== null) {
            const route = cached === 'null' ? null : JSON.parse(cached)
            if (invalidations === startedAt) setInL1(hostname, route)
            return route
        }

        const isUnderBaseDomain = hostname === baseDomain || hostname.endsWith(`.${baseDomain}`)

        // projectId/slug are selected in BOTH branches — metrics attribution
        // and the STATIC output-prefix interpolation need them regardless of
        // which lookup matched.
        const result = isUnderBaseDomain
            ? await pool.query(SLUG_QUERY, [hostname.split('.')[0]])
            : await pool.query(CUSTOM_DOMAIN_QUERY, [hostname])

        const route = result.rows[0] ?? null
        if (invalidations !== startedAt) return route

        // Cache the miss too (as the literal string 'null', disambiguated from
        // JSON.stringify(null) === 'null' by the ternary above being identical
        // either way) — a typo'd or long-deleted hostname shouldn't get a
        // fresh Postgres query on every single request either.
        await cache.set(cacheKey, route ? JSON.stringify(route) : 'null', 'EX', CACHE_TTL_SECONDS)
        setInL1(hostname, route)

        return route
    }

    /**
     * Resolves a HOSTNAME (the full Host header — "myapp.singularitydev.xyz"
     * OR a customer-owned domain like "polyglot.com") to how it should be
     * proxied. Two lookup paths, tried by hostname shape:
     *
     *   1. {slug}.${baseDomain} — the free URL every project already has.
     *      Exactly the original lookup, unchanged: match Project.slug against
     *      the hostname's first label.
     *   2. Anything else — an exact match against CustomDomain.domain. Only a
     *      VERIFIED row routes (see api-server's custom-domain.service.ts for
     *      why: unverified would mean routing traffic for a domain nobody's
     *      proven they actually own). CNAMEs to `cname.${baseDomain}` per that
     *      same service's DNS instructions, so it arrives here with its own
     *      hostname intact, not rewritten to ours.
     *
     * Both paths resolve to the SAME project's activeDeploymentId — a custom
     * domain always points at whatever the subdomain already points at
     * ("the user's most active deployment"), never a separately-chosen one.
     *
     * Returns null for "no such project/domain" or "no RUNNING deployment" —
     * both are legitimate 404s, not errors, so the caller doesn't need to
     * distinguish them.
     *
     * Three-tier lookup: L1 (in-process, ~5s) -> L2 (Redis, 30s) -> Postgres.
     * Without ANY caching, every request to every deployed app would be a
     * Postgres round trip before it could even start proxying — a tax the
     * STATIC path (which had zero DB dependency before DYNAMIC support
     * existed) never paid. 30s (Redis) means a newly-RUNNING deployment starts
     * resolving correctly within 30s of going live even without active
     * invalidation; api-server's invalidateRouteCache makes the common case
     * near-instant instead of waiting out that TTL — and, as of custom
     * domains, invalidates BOTH the slug key and every verified custom domain
     * key for the project, not just the slug's.
     *
     * Hostnames are matched case-insensitively (DNS names are; browsers
     * already send lowercase), so "MyApp.example.com" shares a cache entry
     * and a lookup with "myapp.example.com". The Rust proxy does the same.
     */
    async function resolveRoute(rawHostname, baseDomain) {
        const hostname = rawHostname.toLowerCase()
        const l1Hit = getFromL1(hostname)
        if (l1Hit !== undefined) return l1Hit

        let pending = inFlight.get(hostname)
        if (!pending) {
            pending = lookup(hostname, baseDomain).finally(() => inFlight.delete(hostname))
            inFlight.set(hostname, pending)
        }
        return pending
    }

    /** Drops the listed (lowercase) hostnames from L1; see route-invalidation.js. */
    function invalidateHosts(hosts) {
        invalidations += 1
        deleteHosts(l1Cache, hosts)
    }

    return { resolveRoute, invalidateHosts, inFlightCount: () => inFlight.size }
}

module.exports = { createRouteResolver, CACHE_TTL_SECONDS, CACHE_KEY_PREFIX, L1_TTL_MS }
