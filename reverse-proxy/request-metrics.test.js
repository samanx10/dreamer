const assert = require('node:assert/strict')
const test = require('node:test')
const vectors = require('./tests/metric-vectors.json')
const { latencyBucket, normalizePath } = require('./request-metrics')

// The Rust proxy runs the same vectors (tests/request_metrics_test.rs).
test('latency buckets match the shared vectors', () => {
    for (const [ms, bucket] of vectors.latency) assert.equal(latencyBucket(ms), bucket, `${ms} ms`)
})

test('normalised paths match the shared vectors', () => {
    for (const [url, path] of vectors.paths) assert.equal(normalizePath(url), path, url)
})
