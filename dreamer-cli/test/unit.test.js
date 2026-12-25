import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseEnv } from 'node:util'
import { normalizeApiUrl } from '../src/config.js'
import { formatDotenv } from '../src/dotenv.js'
import { parseGithubRemote } from '../src/git.js'
import { matchProjects } from '../src/project.js'
import { formatLogLine, printable } from '../src/ui.js'

test('reads owner/repo from every GitHub remote form', () => {
  for (const remote of [
    'https://github.com/acme/store.front',
    'https://github.com/acme/store.front.git',
    'https://user:secret@github.com/acme/store.front.git',
    'https://www.github.com/acme/store.front/',
    'git@github.com:acme/store.front.git',
    'ssh://git@github.com/acme/store.front.git',
    'ssh://git@ssh.github.com:443/acme/store.front.git',
    'git://github.com/acme/store.front',
  ]) {
    assert.equal(parseGithubRemote(remote), 'acme/store.front', remote)
  }
  for (const remote of ['https://gitlab.com/acme/x', 'https://evil.com/github.com/acme/x', 'https://notgithub.com/acme/x', '../remote.git', '/srv/github.com/acme/x']) {
    assert.equal(parseGithubRemote(remote), null, remote)
  }
})

test('requires https except on this machine and the local network', () => {
  assert.equal(normalizeApiUrl('https://api.example.com/'), 'https://api.example.com')
  assert.equal(normalizeApiUrl('http://localhost:8000'), 'http://localhost:8000')
  assert.equal(normalizeApiUrl('http://127.0.0.1:8000/'), 'http://127.0.0.1:8000')
  assert.equal(normalizeApiUrl('http://[::1]:8000'), 'http://[::1]:8000')
  for (const url of ['http://192.168.1.20:8000', 'http://10.0.0.5:8000', 'http://172.31.0.2:8000', 'http://homeserver:8000', 'http://dreamer.local:8000', 'http://[fd00::1]:8000']) {
    assert.equal(normalizeApiUrl(url), url)
  }
  for (const url of ['http://api.example.com', 'http://203.0.113.7:8000', 'http://172.32.0.1', 'http://192.168.1.20.example.com', 'http://[2001:db8::1]', 'http://localhost.example.com', 'http://127.0.0.1.example.com', 'ftp://localhost', 'https://a:b@example.com', 'nope']) {
    assert.throws(() => normalizeApiUrl(url), { exitCode: 2 }, url)
  }
})

test('writes .env values that parse back unchanged', () => {
  const values = ['plain', '', 'a b', "it's", 'say "hi"', `both ' and "`, 'two\nlines', 'pa$$word', '# not a comment', 'postgres://u:p@h/db?a=1&b=2', 'C:\\new\\road', ' padded ']
  const variables = values.map((value, index) => ({ key: `KEY_${index}`, value }))
  const { text, unsupported } = formatDotenv(variables)
  assert.deepEqual(unsupported, [])
  assert.deepEqual({ ...parseEnv(text) }, Object.fromEntries(variables.map((v) => [v.key, v.value])))
  assert.deepEqual(formatDotenv([{ key: 'ODD', value: `' " \`` }]), { text: '', unsupported: ['ODD'] })
})

test('removes terminal commands from build output', () => {
  const plain = { isTTY: false }
  assert.equal(printable('\x1b[32mok\x1b[0m', plain), 'ok')
  assert.equal(printable('a\x1b]52;c;c2VjcmV0\x07b\x1b]0;title\x1b\\c', plain), 'abc')
  assert.equal(printable('\x1b[2J\x1b[Hx\x08\x9b31my\tz', plain), 'x31my\tz')
  assert.equal(formatLogLine({ level: 'INFO', message: '10%\r20%\r\n' }, plain), '10%\n20%')

  const terminal = { isTTY: true }
  const saved = process.env.NO_COLOR
  delete process.env.NO_COLOR
  process.env.TERM ||= 'xterm'
  assert.equal(printable('\x1b[32mok\x1b[2J', terminal), '\x1b[32mok\x1b[0m')
  if (saved !== undefined) process.env.NO_COLOR = saved
})

test('an exact slug beats a name', () => {
  const projects = [
    { id: '1', slug: 'site', name: 'Other', repoFullName: 'a/b' },
    { id: '2', slug: 'site-2', name: 'Site', repoFullName: 'A/Site' },
  ]
  assert.deepEqual(matchProjects(projects, 'site').map((p) => p.id), ['1'])
  assert.deepEqual(matchProjects(projects, 'a/site').map((p) => p.id), ['2'])
})
