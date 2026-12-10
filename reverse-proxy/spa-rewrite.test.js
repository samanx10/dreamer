const assert = require('node:assert/strict')
const test = require('node:test')
const { rewriteStaticUrl } = require('./spa-rewrite')

const cases = [
    ['GET', '/', '/index.html'],
    ['GET', '/?utm=campaign', '/index.html?utm=campaign'],
    ['GET', '/dashboard', '/index.html'],
    ['GET', '/dashboard/settings?tab=team', '/index.html?tab=team'],
    ['GET', '/v1.2/dashboard', '/index.html'],
    ['GET', '/docs/', '/index.html'],
    ['GET', '/assets/app.js?v=2', '/assets/app.js?v=2'],
    ['GET', '/robots.txt', '/robots.txt'],
    ['GET', '/missing.css', '/missing.css'],
    ['GET', '/a%2Eb', '/a%2Eb'],
    ['GET', '/%E0%A4%A', '/index.html'],
    ['HEAD', '/dashboard?x=1', '/index.html?x=1'],
    ['POST', '/anything', '/anything'],
    ['PUT', '/?utm=campaign', '/?utm=campaign'],
]

for (const [method, input, expected] of cases) {
    test(`${method} ${input}`, () => {
        assert.equal(rewriteStaticUrl(method, input), expected)
    })
}
