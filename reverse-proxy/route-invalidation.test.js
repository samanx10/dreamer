const assert = require('node:assert/strict')
const test = require('node:test')
const { EventEmitter } = require('node:events')
const {
    ROUTE_INVALIDATE_CHANNEL,
    parseInvalidation,
    deleteHosts,
    subscribeRouteInvalidation,
} = require('./route-invalidation')

test('parses the payload the API publishes', () => {
    assert.equal(ROUTE_INVALIDATE_CHANNEL, 'route-invalidate')
    assert.deepEqual(
        parseInvalidation('{"hosts":["demo-app.singularitydev.xyz","Polyglot.com"]}'),
        ['demo-app.singularitydev.xyz', 'polyglot.com']
    )
})

test('malformed messages are ignored', () => {
    for (const message of ['', 'not json', 'null', '[]', '{}', '{"hosts":"a.com"}', '{"hosts":[]}', '{"hosts":[1,null,""]}']) {
        assert.equal(parseInvalidation(message), null, message)
    }
})

test('deleteHosts removes exactly the listed hosts, whatever their case in L1', () => {
    const l1 = new Map([
        ['demo-app.singularitydev.xyz', 1],
        ['Polyglot.com', 2],
        ['other.singularitydev.xyz', 3],
    ])
    deleteHosts(l1, ['demo-app.singularitydev.xyz', 'polyglot.com'])
    assert.deepEqual([...l1.keys()], ['other.singularitydev.xyz'])
})

test('subscribes to route-invalidate and forwards only valid messages on that channel', async () => {
    const subscriber = new EventEmitter()
    const subscribed = []
    subscriber.subscribe = async (channel) => { subscribed.push(channel) }
    const received = []
    await subscribeRouteInvalidation(subscriber, (hosts) => received.push(hosts))

    subscriber.emit('message', 'route-invalidate', '{"hosts":["a.example.com"]}')
    subscriber.emit('message', 'route-invalidate', '{broken')
    subscriber.emit('message', 'other-channel', '{"hosts":["b.example.com"]}')

    assert.deepEqual(subscribed, ['route-invalidate'])
    assert.deepEqual(received, [['a.example.com']])
})

test('a failed SUBSCRIBE is logged, not thrown', async () => {
    const subscriber = new EventEmitter()
    subscriber.subscribe = async () => { throw new Error('connection closed') }
    const original = console.error
    console.error = () => {}
    try {
        await subscribeRouteInvalidation(subscriber, () => {})
    } finally {
        console.error = original
    }
})
