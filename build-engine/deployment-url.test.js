const test = require('node:test')
const assert = require('node:assert/strict')
const { deploymentUrl } = require('./deployment-url')

test('a server install opens on https without a port', () => {
    assert.equal(deploymentUrl('shop', { BASE_DOMAIN: 'example.com' }), 'https://shop.example.com')
})

test('a laptop install opens on http and the proxy port', () => {
    const env = { BASE_DOMAIN: 'localtest.me', APP_URL_SCHEME: 'http', APP_URL_PORT: '8080' }
    assert.equal(deploymentUrl('shop', env), 'http://shop.localtest.me:8080')
})
