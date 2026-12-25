import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BIN = fileURLToPath(new URL('../bin/dreamer.js', import.meta.url))
export const TOKEN = `dr_${'a'.repeat(46)}`
export const PROJECT = {
  id: '7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11',
  name: 'storefront',
  slug: 'storefront-a1b2c3',
  repoFullName: 'Acme/storefront',
  defaultBranch: 'main',
}
export const DEPLOYMENT_ID = 'b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21'

export function tempDir(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dreamer-cli-')))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return dir
}

export function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
}

/** A repository whose origin says GitHub; ls-remote fails fast instead of going online. */
export function tempRepo(t, remote = 'git@github.com:acme/storefront.git') {
  const cwd = tempDir(t)
  git(cwd, 'init', '-q', '-b', 'main')
  git(cwd, 'commit', '-q', '--allow-empty', '-m', 'init')
  git(cwd, 'remote', 'add', 'origin', remote)
  git(cwd, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  return cwd
}

/** A stand-in API. `routes` maps "GET /path" to a value or a function of the request; [status, body] sets a status. */
export async function fakeApi(t, routes) {
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const url = new URL(req.url, 'http://localhost')
    const request = { method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, body: body && JSON.parse(body) }
    requests.push(request)
    const route = routes[`${req.method} ${url.pathname}`]
    const answer = typeof route === 'function' ? route(request, res) : route
    if (answer === 'drop') return req.socket.destroy()
    const [status, data] = Array.isArray(answer) ? answer : answer === undefined ? [404, { error: 'Not found', code: 'NOT_FOUND' }] : [200, answer]
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { url: `http://127.0.0.1:${server.address().port}`, requests }
}

/** Runs the real binary and resolves with what it printed. */
export function run(t, args, { cwd, api, token = TOKEN, env = {}, input = '', onOutput } = {}) {
  const config = env.XDG_CONFIG_HOME ?? tempDir(t)
  const child = spawn(process.execPath, [BIN, ...args], {
    cwd: cwd ?? config,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: config,
      XDG_CONFIG_HOME: config,
      APPDATA: config,
      GIT_SSH_COMMAND: 'false',
      GIT_CONFIG_GLOBAL: join(config, 'no-gitconfig'),
      ...(api && { DREAMER_API_URL: api.url }),
      ...(token && { DREAMER_TOKEN: token }),
      ...env,
    },
  })
  const result = { stdout: '', stderr: '' }
  for (const stream of ['stdout', 'stderr']) {
    child[stream].on('data', (chunk) => {
      result[stream] += chunk
      onOutput?.(result, child)
    })
  }
  child.stdin.end(input)
  return new Promise((resolve) => child.on('close', (code) => resolve({ ...result, code })))
}
