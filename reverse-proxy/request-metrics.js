// What a request contributes to the metrics beyond plain counters: which
// latency bucket it falls in and which (normalised) path it counts under.
//
// src/request_metrics.rs is the Rust twin. Both are tested against
// tests/metric-vectors.json; change the three together.

// Upper bounds in ms, inclusive, about sqrt(2) apart. One more bucket holds
// everything slower. The API reads the histogram by position, so changing
// this list means a new delta version (see metrics-recorder.js).
const LATENCY_BOUNDS_MS = Object.freeze([
    1, 2, 3, 4, 5, 7, 10, 14, 20, 28, 40, 56, 80, 110, 150, 200, 280, 400, 560, 800, 1100, 1500, 2000, 2800,
    4000, 5600, 8000, 11000, 15000, 30000,
])

function latencyBucket(ms) {
    let low = 0
    let high = LATENCY_BOUNDS_MS.length
    while (low < high) {
        const middle = (low + high) >> 1
        if (ms <= LATENCY_BOUNDS_MS[middle]) high = middle
        else low = middle + 1
    }
    return low
}

const ID = ':id'
const MAX_RAW_LENGTH = 2048
const MAX_SEGMENTS = 6
const MAX_SEGMENT_LENGTH = 80
const MAX_PATH_LENGTH = 120

// Build output and media. One entry per folder and type ("/assets/*.js")
// instead of one per hashed file name.
const ASSET_EXTENSIONS = new Set([
    'js', 'mjs', 'css', 'map', 'wasm', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'woff', 'woff2',
    'ttf', 'otf', 'eot', 'mp3', 'mp4', 'webm', 'ogg', 'wav', 'pdf', 'zip', 'gz',
])

// The segment after one of these is often a one-time secret, whatever it looks like.
const SECRET_PARENTS = new Set([
    'token', 'tokens', 'reset', 'reset-password', 'password', 'verify', 'verify-email', 'confirm', 'activate', 'invite',
    'invites', 'invitation', 'magic', 'magic-link', 'share', 'secret', 'key', 'unsubscribe',
])

/** True for a segment that names one record (or could be a secret) rather than a page. */
function isIdentifier(segment) {
    if (segment.length > MAX_SEGMENT_LENGTH) return true
    let letters = 0 // in the whole segment
    let length = 0 // of the current token (tokens are split by - _ . ~)
    let digits = 0
    let switches = 0 // letter/digit changes inside the token
    let previous = 0 // 0 none, 1 letter, 2 digit

    for (let i = 0; i <= segment.length; i++) {
        const c = i < segment.length ? segment.charCodeAt(i) : 45
        if (c === 45 || c === 95 || c === 46 || c === 126) {
            const mixed = digits > 0 && digits < length
            if (length > 20) return true
            if (digits >= 6 && !mixed) return true
            if (mixed && (length >= 12 || (length >= 8 && switches >= 2))) return true
            length = digits = switches = previous = 0
            continue
        }
        const digit = c >= 48 && c <= 57
        const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
        // Percent-encoding, "@", and anything else unusual: emails, free text.
        if (!digit && !letter) return true
        const kind = digit ? 2 : 1
        if (previous !== 0 && previous !== kind) switches += 1
        previous = kind
        length += 1
        if (digit) digits += 1
        else letters += 1
    }
    return letters === 0
}

/**
 * "/blog/8431/edit?draft=1" -> "/blog/:id/edit". The query string is never
 * looked at, identifiers collapse, and depth and length are bounded.
 */
function normalizePath(url) {
    let raw = url
    if (raw.charCodeAt(0) !== 47) {
        // Absolute-form request target ("GET http://host/path").
        const scheme = raw.indexOf('://')
        const start = scheme === -1 ? -1 : raw.indexOf('/', scheme + 3)
        if (start === -1) return '/'
        raw = raw.slice(start)
    }
    if (raw.length > MAX_RAW_LENGTH) raw = raw.slice(0, MAX_RAW_LENGTH)
    const query = raw.search(/[?#]/)
    if (query !== -1) raw = raw.slice(0, query)

    const segments = raw.split('/')
    let last = segments.length - 1
    while (last > 0 && segments[last] === '') last -= 1

    let path = ''
    let count = 0
    let parent = ''
    for (let i = 0; i <= last; i++) {
        const segment = segments[i]
        if (segment === '') continue
        let name
        const dot = i === last ? segment.lastIndexOf('.') : -1
        const extension = dot === -1 ? '' : segment.slice(dot + 1).toLowerCase()
        if (ASSET_EXTENSIONS.has(extension)) name = `*.${extension}`
        else if (SECRET_PARENTS.has(parent) || isIdentifier(segment)) name = ID
        else name = segment

        if (count === MAX_SEGMENTS || path.length + 1 + name.length > MAX_PATH_LENGTH) return `${path}/*`
        path += `/${name}`
        count += 1
        parent = segment.toLowerCase()
    }
    return path || '/'
}

module.exports = { LATENCY_BOUNDS_MS, latencyBucket, normalizePath }
