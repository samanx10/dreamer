// Where a deployment's static output goes in the bucket, and how browsers
// may cache each file. Pure functions — see output-layout.test.js.
//
// Mirrored from apps/build-engine. MUST match local-engine/api-server's
// src/deployments/output-layout.ts: the API stores the same path on
// Deployment.outputPrefix and passes it here as OUTPUT_PREFIX.

const path = require('path')

const OUTPUTS_ROOT = '__outputs/'

/**
 * `__outputs/{projectSlug}/{deploymentId}/` — one immutable folder per
 * deployment, so a new deploy never overwrites the files a live (or
 * rollback-able) deployment serves. OUTPUT_PREFIX from the API wins when
 * set; the computed path is the same value for jobs enqueued before the API
 * started sending it.
 */
function resolveOutputPrefix({ outputPrefix, projectSlug, deploymentId }) {
    if (outputPrefix) {
        const normalized = outputPrefix.endsWith('/') ? outputPrefix : `${outputPrefix}/`
        if (!normalized.startsWith(`${OUTPUTS_ROOT}${projectSlug}/`) || normalized.includes('..')) {
            throw new Error(`OUTPUT_PREFIX "${outputPrefix}" is not inside ${OUTPUTS_ROOT}${projectSlug}/`)
        }
        return normalized
    }
    if (!projectSlug || !deploymentId) {
        throw new Error('PROJECT_SLUG and DEPLOYMENT_ID are required to compute the output prefix')
    }
    return `${OUTPUTS_ROOT}${projectSlug}/${deploymentId}/`
}

/** S3 key for one file of the build output (relative path from readdirSync, any OS separator). */
function objectKeyFor(prefix, relativeFile) {
    return prefix + relativeFile.split(path.sep).join('/')
}

const IMMUTABLE = 'public, max-age=31536000, immutable'
const REVALIDATE = 'no-cache'

// A content hash in a file name: "index-BdQx2k9a.js", "main.3f2a1b9c.css",
// "logo.5d5d9eef.svg". The token must look like a hash, not a word — it
// needs a digit, or both upper and lower case — so "my-components.js" is
// NOT treated as hashed. Wrongly marking a file immutable is the dangerous
// mistake: the browser would keep a stale copy of /my-components.js
// forever, because the public URL doesn't change between deployments.
const HASH_TOKEN = /[.-]([A-Za-z0-9_]{8,})\.[A-Za-z0-9]+$/

function looksLikeHash(token) {
    if (/^[0-9a-f]{8,}$/.test(token) && /[0-9]/.test(token)) return true
    if (/[0-9]/.test(token)) return true
    return /[a-z]/.test(token) && /[A-Z]/.test(token)
}

/**
 * Cache-Control for one uploaded file. HTML always revalidates (it names the
 * current hashed assets); content-hashed files are immutable; everything
 * else revalidates. Next.js puts only hashed files under _next/static/.
 */
function cacheControlFor(relativeKey) {
    const key = relativeKey.split(path.sep).join('/').replace(/^\/+/, '')
    const lower = key.toLowerCase()
    if (lower.endsWith('.html') || lower.endsWith('.htm')) return REVALIDATE
    if (lower.startsWith('_next/static/')) return IMMUTABLE

    const match = path.posix.basename(key).match(HASH_TOKEN)
    if (match && looksLikeHash(match[1])) return IMMUTABLE
    return REVALIDATE
}

module.exports = { OUTPUTS_ROOT, IMMUTABLE, REVALIDATE, resolveOutputPrefix, objectKeyFor, cacheControlFor }
