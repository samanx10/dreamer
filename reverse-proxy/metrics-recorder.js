const Redis = require('ioredis')
const { latencyBucket, normalizePath } = require('./request-metrics')

// Separate connection from deployment-lookup.js's route-cache client, so a
// slow flush can never head-of-line-block a lookup (or vice versa).
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    // Capped exponential backoff — hammering reconnects during an outage
    // can itself prolong a per-command quota exhaustion.
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
})

// Without this listener, Node's EventEmitter contract makes any 'error'
// event THROW and kill the whole process — taking every deployed site down.
redis.on('error', (err) => {
    console.error('[metrics-recorder] Redis error:', err)
})

// Durable storage granularity: api-server ends up with one Postgres row per
// bucket. Keep in sync with its METRICS_INTERVAL_MS. NOT the Redis flush
// frequency — that's FLUSH_INTERVAL_MS below.
const INTERVAL_MS = 5 * 60 * 1000

// TTL well past one interval width as a safety net: if api-server's flush
// job is down, keys self-expire instead of growing forever. Metrics are
// observability data — losing a window is acceptable.
const KEY_TTL_SECONDS = 60 * 60 // 1 hour

// Memory bounds for one project-interval between two flushes. Beyond them,
// further visitors aren't counted and further paths count as "other", so a
// scanner requesting random URLs from random addresses can't grow this
// process, Redis or Postgres. src/metrics.rs has the same numbers.
const MAX_VISITORS_PER_BUCKET = 10_000
const MAX_PATHS_PER_BUCKET = 200
const MAX_PATHS_PER_FLUSH = 50

/**
 * Requests only mutate this in-process Map — zero I/O on the hot path. A
 * timer drains it to Redis with a small, ~fixed number of commands PER
 * ACTIVE PROJECT-INTERVAL regardless of request count: command volume
 * scales with projects-with-traffic × flushes-per-hour, not requests.
 *
 * Trade-off: a crash loses up to FLUSH_INTERVAL_MS of buffered metrics.
 */
let buckets = new Map() // "{projectId}:{intervalStart}" -> accumulator

// Tracks which members have already had EXPIRE sent. Must be module-level
// and survive flush()'s Map swap (buckets are discarded each cycle, so a
// flag on the bucket object wouldn't persist). Pruned once an interval's
// window has closed — a member is never reused after that.
const expirySentFor = new Set()

function statusClass(statusCode) {
    if (statusCode >= 200 && statusCode < 300) return '2xx'
    if (statusCode >= 300 && statusCode < 400) return '3xx'
    if (statusCode >= 400 && statusCode < 500) return '4xx'
    return '5xx'
}

/**
 * Records one proxied request against its project. Purely in-memory; never
 * allowed to throw into the request cycle it observes.
 *
 * @param {object} sample what response-metrics.js measured
 * @param {string} sample.projectId
 * @param {string} sample.clientIp
 * @param {number} sample.status
 * @param {number} sample.elapsedMs until the response was complete
 * @param {number} sample.latencyMs until the response headers were ready
 * @param {number} sample.bytes response body bytes
 * @param {string} sample.url the request target as the client sent it
 */
function recordRequest({ projectId, clientIp, status, elapsedMs, latencyMs, bytes, url }) {
    if (!projectId) return

    try {
        const intervalStart = Math.floor(Date.now() / INTERVAL_MS) * INTERVAL_MS
        const member = `${projectId}:${intervalStart}`

        let bucket = buckets.get(member)
        if (!bucket) {
            bucket = {
                requests: 0,
                visitorIps: new Set(),
                status2xx: 0,
                status3xx: 0,
                status4xx: 0,
                status5xx: 0,
                bytes: 0,
                rtSum: 0,
                rtMax: 0,
                latency: new Map(), // bucket index -> count
                paths: new Map(), // normalised path -> [requests, 4xx, 5xx]
                otherPaths: [0, 0, 0],
            }
            buckets.set(member, bucket)
        }

        bucket.requests += 1
        if (bucket.visitorIps.size < MAX_VISITORS_PER_BUCKET) bucket.visitorIps.add(clientIp || 'unknown')
        const statusKind = statusClass(status)
        bucket[`status${statusKind}`] += 1
        bucket.bytes += bytes
        const rt = Math.round(elapsedMs)
        bucket.rtSum += rt
        if (rt > bucket.rtMax) bucket.rtMax = rt

        const latency = latencyBucket(Math.round(latencyMs))
        bucket.latency.set(latency, (bucket.latency.get(latency) ?? 0) + 1)

        const path = normalizePath(url)
        let counts = bucket.paths.get(path)
        if (!counts && bucket.paths.size < MAX_PATHS_PER_BUCKET) {
            counts = [0, 0, 0]
            bucket.paths.set(path, counts)
        }
        counts ??= bucket.otherPaths
        counts[0] += 1
        if (statusKind === '4xx') counts[1] += 1
        else if (statusKind === '5xx') counts[2] += 1
    } catch (err) {
        console.error('[metrics-recorder] failed to record request:', err)
    }
}

/**
 * The latency histogram and top paths of one flush, as one JSON string.
 *
 * One list entry instead of a counter per latency bucket and per path: Redis
 * providers bill per command, and this keeps the cost at two commands per
 * project-interval however many paths a site has. metrics-aggregator.ts reads
 * and merges the entries. src/metrics.rs writes the same format:
 *
 *   {"v":1,"lat":[[bucket,count],...],"paths":[[path,requests,4xx,5xx],...],"other":[requests,4xx,5xx]}
 */
function encodeDelta(bucket) {
    const ranked = [...bucket.paths].sort(([a, x], [b, y]) => y[0] - x[0] || (a < b ? -1 : 1))
    const other = [...bucket.otherPaths]
    for (const [, counts] of ranked.slice(MAX_PATHS_PER_FLUSH)) counts.forEach((count, i) => (other[i] += count))
    return JSON.stringify({
        v: 1,
        lat: [...bucket.latency].sort(([a], [b]) => a - b),
        paths: ranked.slice(0, MAX_PATHS_PER_FLUSH).map(([path, counts]) => [path, ...counts]),
        other,
    })
}

/**
 * Drains accumulated buckets into Redis. Swaps in a fresh Map BEFORE any
 * await so requests landing mid-flush accumulate into the new map instead
 * of racing writes into one being drained — no lock needed.
 */
async function flush() {
    if (buckets.size === 0) return

    const toFlush = buckets
    buckets = new Map()

    return flushSnapshot(toFlush)
}

async function flushSnapshot(snapshot) {
    if (snapshot.size === 0) return

    const pipeline = redis.pipeline()
    const nowMaxCandidates = [] // [{ base, rtMax }] — read-compare-write after the pipeline

    for (const [member, bucket] of snapshot) {
        const base = `metrics:${member}`

        pipeline.sadd('metrics:active-intervals', member)
        if (bucket.requests > 0) pipeline.incrby(`${base}:requests`, bucket.requests)
        if (bucket.status2xx > 0) pipeline.incrby(`${base}:status:2xx`, bucket.status2xx)
        if (bucket.status3xx > 0) pipeline.incrby(`${base}:status:3xx`, bucket.status3xx)
        if (bucket.status4xx > 0) pipeline.incrby(`${base}:status:4xx`, bucket.status4xx)
        if (bucket.status5xx > 0) pipeline.incrby(`${base}:status:5xx`, bucket.status5xx)
        if (bucket.visitorIps.size > 0) pipeline.pfadd(`${base}:visitors`, ...bucket.visitorIps)
        if (bucket.bytes > 0) pipeline.incrby(`${base}:bytes`, bucket.bytes)
        if (bucket.rtSum > 0) pipeline.incrby(`${base}:rt_sum`, bucket.rtSum)

        // The API empties this list on every sweep, so the key is recreated
        // all the time and needs its TTL with each write.
        pipeline.rpush(`${base}:deltas`, encodeDelta(bucket))
        pipeline.expire(`${base}:deltas`, KEY_TTL_SECONDS)

        // EXPIRE sent exactly once per member for the interval's life —
        // see expirySentFor. One hour comfortably outlives the 5-minute
        // window without refreshes.
        if (!expirySentFor.has(member)) {
            pipeline.expire('metrics:active-intervals', KEY_TTL_SECONDS)
            pipeline.expire(`${base}:requests`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:status:2xx`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:status:3xx`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:status:4xx`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:status:5xx`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:visitors`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:bytes`, KEY_TTL_SECONDS)
            pipeline.expire(`${base}:rt_sum`, KEY_TTL_SECONDS)
            expirySentFor.add(member)
        }

        if (bucket.rtMax > 0) nowMaxCandidates.push({ base, rtMax: bucket.rtMax })
    }

    try {
        await pipeline.exec()
    } catch (err) {
        console.error('[metrics-recorder] flush pipeline failed (this flush cycle\'s counts are lost, next cycle continues normally):', err)
        return // don't attempt rt_max below against a pipeline that may not have applied
    }

    pruneExpirySentFor()

    // rt_max has no single INCR-style equivalent — GET + conditional SET.
    // A lost race would at worst undercount a peak; exact counters above
    // are unaffected.
    for (const { base, rtMax } of nowMaxCandidates) {
        try {
            const rtMaxKey = `${base}:rt_max`
            const current = Number(await redis.get(rtMaxKey)) || 0
            if (rtMax > current) {
                await redis.set(rtMaxKey, rtMax, 'EX', KEY_TTL_SECONDS)
            }
        } catch (err) {
            console.error('[metrics-recorder] rt_max update failed for', base, err)
        }
    }
}

const FLUSH_INTERVAL_MS = Number(process.env.METRICS_FLUSH_INTERVAL_MS) || 10_000

/** Drops members whose interval has closed — they'd never be seen again. */
function pruneExpirySentFor() {
    const now = Date.now()
    for (const member of expirySentFor) {
        const intervalStart = Number(member.slice(member.lastIndexOf(':') + 1))
        if (now >= intervalStart + INTERVAL_MS) {
            expirySentFor.delete(member)
        }
    }
}

let flushTimer = null

/** Called once from index.js at process boot. */
function startFlushLoop() {
    if (flushTimer) return
    flushTimer = setInterval(() => {
        flush().catch((err) => console.error('[metrics-recorder] flush failed:', err))
    }, FLUSH_INTERVAL_MS)
    flushTimer.unref?.() // don't hold the process open just for this timer
}

/** Graceful shutdown: one last flush before exit. */
async function stopFlushLoop() {
    if (flushTimer) clearInterval(flushTimer)
    await flush().catch((err) => console.error('[metrics-recorder] final flush failed:', err))
}

module.exports = { recordRequest, startFlushLoop, stopFlushLoop }
