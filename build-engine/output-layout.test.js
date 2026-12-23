const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveOutputPrefix, objectKeyFor, cacheControlFor, IMMUTABLE, REVALIDATE } = require('./output-layout')

const ID = '6f1c2b1e-8d7a-4c1b-9b7e-0a1b2c3d4e5f'

test('computes the per-deployment prefix from PROJECT_SLUG + DEPLOYMENT_ID', () => {
    assert.equal(resolveOutputPrefix({ projectSlug: 'my-app', deploymentId: ID }), `__outputs/my-app/${ID}/`)
})

test('OUTPUT_PREFIX from the API wins and gets a trailing slash', () => {
    assert.equal(
        resolveOutputPrefix({ outputPrefix: `__outputs/my-app/${ID}`, projectSlug: 'my-app', deploymentId: 'other' }),
        `__outputs/my-app/${ID}/`
    )
})

test('refuses an OUTPUT_PREFIX outside the project folder', () => {
    assert.throws(() => resolveOutputPrefix({ outputPrefix: '__outputs/other-app/x/', projectSlug: 'my-app', deploymentId: ID }))
    assert.throws(() => resolveOutputPrefix({ outputPrefix: '__outputs/my-app/../other/', projectSlug: 'my-app', deploymentId: ID }))
})

test('refuses to compute a prefix without both ids', () => {
    assert.throws(() => resolveOutputPrefix({ projectSlug: 'my-app' }))
})

test('object keys always use forward slashes', () => {
    const prefix = `__outputs/my-app/${ID}/`
    assert.equal(objectKeyFor(prefix, 'assets/index-BdQx2k9a.js'), `${prefix}assets/index-BdQx2k9a.js`)
    assert.equal(objectKeyFor(prefix, 'index.html'), `${prefix}index.html`)
})

test('html always revalidates, even when hashed', () => {
    assert.equal(cacheControlFor('index.html'), REVALIDATE)
    assert.equal(cacheControlFor('about/index.html'), REVALIDATE)
    assert.equal(cacheControlFor('page-3f2a1b9c.html'), REVALIDATE)
})

test('content-hashed assets are immutable', () => {
    assert.equal(cacheControlFor('assets/index-BdQx2k9a.js'), IMMUTABLE) // Vite
    assert.equal(cacheControlFor('assets/index-DiwrgTda.css'), IMMUTABLE) // Vite, mixed case, no digit
    assert.equal(cacheControlFor('static/js/main.3f2a1b9c.js'), IMMUTABLE) // CRA
    assert.equal(cacheControlFor('static/media/logo.6ce24c58023cc2f8fd88fe9d219db6c6.svg'), IMMUTABLE)
    assert.equal(cacheControlFor('_next/static/chunks/app/page.js'), IMMUTABLE) // Next export
})

test('unhashed files revalidate, including look-alike words', () => {
    assert.equal(cacheControlFor('favicon.ico'), REVALIDATE)
    assert.equal(cacheControlFor('robots.txt'), REVALIDATE)
    assert.equal(cacheControlFor('assets/logo.png'), REVALIDATE)
    assert.equal(cacheControlFor('js/my-components.js'), REVALIDATE)
    assert.equal(cacheControlFor('styles/main.stylesheet.css'), REVALIDATE)
})
