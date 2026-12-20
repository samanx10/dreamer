const test = require('node:test')
const assert = require('node:assert/strict')
const { isValidCommitHash, isValidBranchName } = require('./git-refs')

test('accepts abbreviated and full lowercase commit hashes', () => {
    assert.ok(isValidCommitHash('abc1234'))
    assert.ok(isValidCommitHash('0123456789abcdef0123456789abcdef01234567'))
})

test('rejects malformed commit hashes', () => {
    for (const bad of ['', 'abc123', 'ABC1234', 'abc1234; rm -rf /', '--upload-pack=x', 'g'.repeat(7), 'a'.repeat(41), undefined]) {
        assert.equal(isValidCommitHash(bad), false, `expected ${JSON.stringify(bad)} to be rejected`)
    }
})

test('accepts ordinary branch names', () => {
    for (const ok of ['main', 'develop', 'feature/new-thing', 'release-1.2', 'user/fix_bug', 'v2.0.x']) {
        assert.ok(isValidBranchName(ok), `expected ${ok} to be accepted`)
    }
})

test('rejects option-like and malformed branch names', () => {
    const bad = [
        '', '-b', '--upload-pack=touch /tmp/x', '@', 'a..b', 'a b', 'a~1', 'a^', 'a:b', 'a?', 'a*', 'a[b', 'a\\b',
        'a@{1}', '/main', 'main/', 'a//b', 'main.', '.hidden', 'a/.b', 'x.lock', 'a/x.lock', 'a\nb', 'a'.repeat(256), undefined,
    ]
    for (const name of bad) {
        assert.equal(isValidBranchName(name), false, `expected ${JSON.stringify(name)} to be rejected`)
    }
})
