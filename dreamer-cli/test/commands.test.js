import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { DEPLOYMENT_ID, fakeApi, git, PROJECT, run, tempDir, tempRepo, TOKEN } from './helpers.js'

const ALL_SCOPES = ['projects:read', 'deployments:read', 'deployments:write', 'env:read', 'env:reveal']
const whoami = (scopes = ALL_SCOPES) => ({
  user: { id: 'u', name: 'Ada', email: 'ada@example.com' },
  token: { id: 't', name: 'CI', scopes, expiresAt: null },
})
const line = (sequence, message, level = 'INFO') => ({ id: String(sequence), sequence, message, level, source: 'build', timestamp: '2026-12-25T00:00:00Z' })

/** An API with one project whose deployment goes through `statuses`, one per poll. */
function deployRoutes(statuses, logs = [], last = {}) {
  let poll = 0
  return {
    'GET /api/projects': { projects: [PROJECT] },
    [`GET /api/projects/${PROJECT.id}/deployments`]: { deployments: [{ id: DEPLOYMENT_ID, slug: 'quick-fox' }], nextCursor: null },
    [`POST /api/projects/${PROJECT.id}/deployments`]: () => [201, { deployment: { id: DEPLOYMENT_ID, slug: 'quick-fox', status: 'QUEUED' } }],
    [`GET /api/deployments/${DEPLOYMENT_ID}`]: () => {
      const status = statuses[Math.min(poll++, statuses.length - 1)]
      return { deployment: { id: DEPLOYMENT_ID, slug: 'quick-fox', status, ...last } }
    },
    [`GET /api/deployments/${DEPLOYMENT_ID}/logs`]: ({ query }) => ({ logs: logs.filter((l) => l.sequence > Number(query.get('after') ?? 0)) }),
  }
}

test('login --with-token stores the token privately and never prints it', async (t) => {
  const api = await fakeApi(t, { 'GET /api/cli/whoami': whoami() })
  const config = tempDir(t)
  const env = { XDG_CONFIG_HOME: config }
  const login = await run(t, ['login', '--with-token'], { api, token: null, env, input: `${TOKEN}\n` })
  assert.equal(login.code, 0, login.stderr)
  assert.ok(!(login.stdout + login.stderr).includes(TOKEN))

  const file = join(config, 'dreamer', 'credentials.json')
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).hosts[api.url].token, TOKEN)
  if (process.platform !== 'win32') {
    assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.equal(statSync(join(config, 'dreamer')).mode & 0o777, 0o700)
  }

  // The stored token stays with the API that issued it.
  const other = await fakeApi(t, { 'GET /api/cli/whoami': whoami() })
  const elsewhere = await run(t, ['whoami'], { api: other, token: null, env })
  assert.equal(elsewhere.code, 3)
  assert.equal(other.requests.length, 0)

  assert.equal((await run(t, ['whoami'], { api, token: null, env })).code, 0)
  assert.equal((await run(t, ['logout'], { api, token: null, env })).code, 0)
  assert.equal((await run(t, ['whoami'], { api, token: null, env })).code, 3)
})

test('without an API address it says how to give one, and remembers it after login', async (t) => {
  const missing = await run(t, ['whoami'])
  assert.equal(missing.code, 2)
  assert.match(missing.stderr, /address of your API isn't set/)
  assert.match(missing.stderr, /--api-url .*DREAMER_API_URL/)
  const json = await run(t, ['whoami', '--json'])
  assert.equal(JSON.parse(json.stdout).error.code, 'API_URL_REQUIRED')

  const api = await fakeApi(t, { 'GET /api/cli/whoami': whoami() })
  const env = { XDG_CONFIG_HOME: tempDir(t) }
  const login = await run(t, ['login', '--with-token', '--api-url', api.url], { token: null, env, input: `${TOKEN}\n` })
  assert.equal(login.code, 0, login.stderr)
  assert.equal((await run(t, ['whoami'], { token: null, env })).code, 0)
})

test('browser login waits for the approval', async (t) => {
  let polls = 0
  const api = await fakeApi(t, {
    'POST /api/cli/login': () => [201, { deviceCode: 'device-secret', userCode: 'ABCD-EFGH', verificationUrl: 'http://localhost:3000/dashboard/cli', expiresInSeconds: 600, pollIntervalSeconds: 0.05 }],
    'POST /api/cli/login/token': () => (++polls < 3 ? { status: 'pending' } : { status: 'approved', token: TOKEN, apiToken: {} }),
    'GET /api/cli/whoami': whoami(),
  })
  const result = await run(t, ['login', '--no-browser'], { api, token: null })
  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stderr, /ABCD-EFGH/)
  assert.ok(!result.stderr.includes('device-secret') && !result.stderr.includes(TOKEN))
})

test('a refused browser login exits 3', async (t) => {
  const api = await fakeApi(t, {
    'POST /api/cli/login': () => [201, { deviceCode: 'd', userCode: 'ABCD-EFGH', verificationUrl: 'http://localhost:3000/dashboard/cli', expiresInSeconds: 600, pollIntervalSeconds: 0.05 }],
    'POST /api/cli/login/token': { status: 'denied' },
  })
  assert.equal((await run(t, ['login', '--no-browser'], { api, token: null })).code, 3)
})

test('a token on the command line is refused without repeating it', async (t) => {
  const api = await fakeApi(t, {})
  for (const args of [['whoami', '--token', TOKEN], ['login', `--token=${TOKEN}`], ['login', TOKEN]]) {
    const result = await run(t, args, { api })
    assert.equal(result.code, 2)
    assert.ok(!(result.stdout + result.stderr).includes(TOKEN))
  }
  assert.equal(api.requests.length, 0)
})

test('something that is not our token is refused without repeating or sending it', async (t) => {
  const api = await fakeApi(t, {})
  const result = await run(t, ['whoami'], { api, token: 'ghp_someoneElsesSecret' })
  assert.equal(result.code, 3)
  assert.ok(!result.stderr.includes('ghp_'))
  assert.equal(api.requests.length, 0)
})

test('the token does not follow a redirect', async (t) => {
  const other = await fakeApi(t, { 'GET /api/cli/whoami': whoami() })
  const api = await fakeApi(t, {
    'GET /api/cli/whoami': (_req, res) => {
      res.setHeader('location', `${other.url}/api/cli/whoami`)
      return [302, {}]
    },
  })
  assert.equal((await run(t, ['whoami'], { api })).code, 1)
  assert.equal(other.requests.length, 0)
})

test('deploy prints logs to stderr and only the URL to stdout', async (t) => {
  const api = await fakeApi(t, deployRoutes(['QUEUED', 'BUILDING', 'RUNNING'], [line(1, 'installing'), line(2, 'built')], { url: 'https://shop.example.com', commitHash: 'abcdef1234', commitMessage: 'Fix cart' }))
  const result = await run(t, ['deploy'], { api, cwd: tempRepo(t) })
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.stdout, 'https://shop.example.com\n')
  assert.match(result.stderr, /installing\n[\s\S]*built\n[\s\S]*Live: abcdef1 Fix cart/)
  assert.equal(api.requests.filter((r) => r.method === 'POST').length, 1)
  for (const request of api.requests) assert.equal(request.headers.authorization, `Bearer ${TOKEN}`)
})

test('a failed build exits 1 and says why', async (t) => {
  const api = await fakeApi(t, deployRoutes(['BUILDING', 'FAILED'], [line(1, 'boom', 'ERROR')], { errorMessage: 'The build command exited with code 2', errorStep: 'build' }))
  const cwd = tempRepo(t)
  const text = await run(t, ['deploy'], { api, cwd })
  assert.equal(text.code, 1)
  assert.equal(text.stdout, '')
  assert.match(text.stderr, /failed at the build step: The build command exited with code 2/)

  const json = await run(t, ['deploy', '--json'], { api, cwd })
  assert.equal(json.code, 1)
  assert.equal(JSON.parse(json.stdout).deployment.status, 'FAILED')
})

test('deploy warns about work that is not on GitHub', async (t) => {
  const api = await fakeApi(t, deployRoutes(['RUNNING']))
  const cwd = tempRepo(t)
  git(cwd, 'commit', '-q', '--allow-empty', '-m', 'local only')
  writeFileSync(join(cwd, 'draft.txt'), '')
  const ahead = await run(t, ['deploy', '--no-wait'], { api, cwd })
  assert.match(ahead.stderr, /1 uncommitted change won't/)
  assert.match(ahead.stderr, /1 commit not pushed/)

  git(cwd, 'checkout', '-q', '-b', 'feature')
  assert.match((await run(t, ['deploy', '--no-wait'], { api, cwd })).stderr, /You're on feature, but this project deploys main/)
})

test('a deploy is not sent twice when the connection drops', async (t) => {
  const routes = deployRoutes(['RUNNING'])
  routes[`POST /api/projects/${PROJECT.id}/deployments`] = 'drop'
  const api = await fakeApi(t, routes)
  assert.equal((await run(t, ['deploy'], { api, cwd: tempRepo(t) })).code, 1)
  assert.equal(api.requests.filter((r) => r.method === 'POST').length, 1)
})

test('logs -f reconnects without losing or repeating lines', async (t) => {
  const all = Array.from({ length: 6 }, (_, i) => line(i + 1, `line ${i + 1}`))
  let polls = 0
  const routes = deployRoutes(['BUILDING'])
  routes[`GET /api/deployments/${DEPLOYMENT_ID}`] = () => {
    polls++
    if (polls === 2 || polls === 3) return 'drop'
    return { deployment: { id: DEPLOYMENT_ID, status: polls < 4 ? 'BUILDING' : 'RUNNING' } }
  }
  routes[`GET /api/deployments/${DEPLOYMENT_ID}/logs`] = ({ query }) => ({ logs: all.slice(0, polls * 2).filter((l) => l.sequence > Number(query.get('after'))) })
  const api = await fakeApi(t, routes)
  const result = await run(t, ['logs', '-f', DEPLOYMENT_ID], { api })
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.stdout, all.map((l) => `${l.message}\n`).join(''))
  assert.match(result.stderr, /Trying again/)
  assert.match(result.stderr, /Reconnected/)
})

test('logs -f exits 1 when the build failed', async (t) => {
  const api = await fakeApi(t, deployRoutes(['FAILED'], [line(1, 'boom')]))
  const result = await run(t, ['logs', '-f', '--json'], { api, cwd: tempRepo(t) })
  assert.equal(result.code, 1)
  assert.equal(JSON.parse(result.stdout).message, 'boom')
})

test('Ctrl+C stops following with 130', { skip: process.platform === 'win32' && 'no SIGINT for child processes' }, async (t) => {
  const api = await fakeApi(t, deployRoutes(['BUILDING'], [line(1, 'working')]))
  let pressed = false
  const result = await run(t, ['deploy'], {
    api,
    cwd: tempRepo(t),
    onOutput: ({ stderr }, child) => {
      if (pressed || !stderr.includes('working')) return
      pressed = true
      child.kill('SIGINT')
    },
  })
  assert.equal(result.code, 130)
  assert.match(result.stderr, /The deployment continues/)
})

test('link remembers a choice, and a folder without one says what to do', async (t) => {
  const api = await fakeApi(t, deployRoutes(['RUNNING'], [line(1, 'hello')]))
  const cwd = tempDir(t)
  const lost = await run(t, ['logs'], { api, cwd })
  assert.equal(lost.code, 1)
  assert.match(lost.stderr, /dreamer link/)

  assert.equal((await run(t, ['link', PROJECT.slug], { api, cwd })).code, 0)
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, '.dreamer', 'project.json'), 'utf8')), { projectId: PROJECT.id, name: PROJECT.name })
  assert.equal((await run(t, ['logs'], { api, cwd })).stdout, 'hello\n')
})

function envRoutes(scopes) {
  const variable = (id, key, value) => ({ id, key, value, isSecret: value === null })
  return {
    'GET /api/cli/whoami': whoami(scopes),
    'GET /api/projects': { projects: [PROJECT] },
    [`GET /api/projects/${PROJECT.id}/env-variables`]: { envVariables: [variable('1', 'NAME', 'shop'), variable('2', 'SECRET', null)] },
    'POST /api/env-variables/2/reveal': { value: 'top secret' },
  }
}

test('env pull writes a private file and does not replace one silently', async (t) => {
  const api = await fakeApi(t, envRoutes())
  const cwd = tempRepo(t)
  const file = join(cwd, '.env.local')
  const first = await run(t, ['env', 'pull'], { api, cwd })
  assert.equal(first.code, 0, first.stderr)
  assert.equal(readFileSync(file, 'utf8'), "NAME=shop\nSECRET='top secret'\n")
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.match(first.stderr, /not in \.gitignore/)
  assert.ok(!(first.stdout + first.stderr).includes('top secret'))
  assert.equal(api.requests.find((r) => r.path.endsWith('/env-variables')).query.get('environment'), 'DEVELOPMENT')

  writeFileSync(file, 'MINE=1\n')
  const before = api.requests.length
  assert.equal((await run(t, ['env', 'pull'], { api, cwd })).code, 1)
  assert.equal(readFileSync(file, 'utf8'), 'MINE=1\n')
  assert.equal(api.requests.length, before, 'no secret leaves the server for nothing')

  writeFileSync(join(cwd, '.gitignore'), '.env.local\n')
  const forced = await run(t, ['env', 'pull', '--force', '--only', 'NAME'], { api, cwd })
  assert.equal(readFileSync(file, 'utf8'), 'NAME=shop\n')
  assert.doesNotMatch(forced.stderr, /gitignore/)

  git(cwd, 'add', '-f', '.env.local')
  assert.match((await run(t, ['env', 'pull', '--force'], { api, cwd })).stderr, /tracked by git/)
})

test('env pull writes nothing when a value cannot be read', async (t) => {
  const cwd = tempRepo(t)
  const limited = envRoutes()
  limited['POST /api/env-variables/2/reveal'] = () => [429, { error: 'Too many reveals', code: 'REVEAL_RATE_LIMITED' }]
  assert.equal((await run(t, ['env', 'pull'], { api: await fakeApi(t, limited), cwd })).code, 1)
  assert.equal((await run(t, ['env', 'pull'], { api: await fakeApi(t, envRoutes(['projects:read', 'env:read'])), cwd })).code, 3)
  assert.ok(!existsSync(join(cwd, '.env.local')))
})

test('usage mistakes exit 2, errors are JSON with --json', async (t) => {
  const api = await fakeApi(t, { 'GET /api/cli/whoami': [401, { error: 'This API token was revoked', code: 'API_TOKEN_REVOKED' }] })
  assert.equal((await run(t, ['nope'], { api })).code, 2)
  assert.equal((await run(t, ['deploy', '--nope'], { api })).code, 2)
  assert.equal((await run(t, ['whoami'], { env: { DREAMER_API_URL: 'http://api.example.com' } })).code, 2)
  const revoked = await run(t, ['whoami', '--json'], { api })
  assert.equal(revoked.code, 3)
  assert.equal(JSON.parse(revoked.stdout).error.code, 'API_TOKEN_REVOKED')
})
