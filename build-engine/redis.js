const { randomBytes } = require('crypto')
const Redis = require('ioredis')

const publisher = new Redis(process.env.REDIS_URL || 'redis://localhost:6379')

// Log lines go out on this Pub/Sub channel. Contract is kept in sync BY
// HAND with api-server's src/realtime/realtime.types.ts — no shared package
// enforces it.
const CHANNEL = `deployment:${process.env.DEPLOYMENT_ID}`

// status / commit_info / image_ready go ONLY to this durable stream, never
// PUBLISH: a PUBLISH is lost while api-server restarts, a stream entry waits
// in the consumer group. One path also means api-server never applies the
// same transition twice. Key, MAXLEN and the `deploymentId` + `payload`
// fields MUST match api-server's realtime/deployment-events-stream.ts and
// log-relay.ts.
const STREAM_KEY = 'deployment-events-stream'
const STREAM_MAXLEN = 100000

// Every api-server process subscribed to CHANNEL receives, and stores, every
// line. `lineId` (unique per line, across restarts of this container) lets
// the database keep one copy; `seq` gives the line the same position whichever
// process stores it. All log lines of a build come from this one process.
const RUN_ID = randomBytes(6).toString('hex')
let lineCount = 0

function publishLog(message, level = 'INFO', source = 'build') {
    const seq = ++lineCount
    publisher.publish(CHANNEL, JSON.stringify({ type: 'log', level, message, source, lineId: `${RUN_ID}-${seq}`, seq }))
}

// Commands run in order on one connection, so the last entry is flushed
// before script.js's publisher.quit(). Errors are logged, never thrown.
function addDurableEvent(event) {
    return publisher
        .xadd(
            STREAM_KEY,
            'MAXLEN',
            '~',
            STREAM_MAXLEN,
            '*',
            'deploymentId',
            process.env.DEPLOYMENT_ID,
            'payload',
            JSON.stringify(event)
        )
        .catch((err) => console.error(`Failed to add ${event.type} event to ${STREAM_KEY}:`, err.message))
}

function publishStatus(status, extra = {}) {
    return addDurableEvent({ type: 'status', status, ...extra })
}

function publishCommitInfo(commitInfo) {
    return addDurableEvent({ type: 'commit_info', ...commitInfo })
}

// DYNAMIC hand-off: publishing image_ready is what makes api-server start
// the app container. That happens THERE, not here — a compromised build
// container should never be able to start/stop arbitrary host containers.
function publishImageReady(imageInfo) {
    return addDurableEvent({ type: 'image_ready', ...imageInfo })
}

module.exports = {
    publishLog,
    publishStatus,
    publishCommitInfo,
    publishImageReady,
    publisher,
    STREAM_KEY,
    STREAM_MAXLEN
}
