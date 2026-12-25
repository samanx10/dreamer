import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'
import { CliError, EXIT, usageError } from './errors.js'

const TOKEN_FORMAT = /^dr_[0-9A-Za-z]{46}$/

export function configDir(env = process.env) {
  if (platform() === 'win32') return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'dreamer')
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'dreamer')
}

const credentialsPath = () => join(configDir(), 'credentials.json')

/** Writes through a temporary file, so the target is never half written or, for a moment, readable by others. */
export function writePrivateFile(path, content) {
  const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(temporary, content, { mode: 0o600, flag: 'wx' })
    renameSync(temporary, path)
  } catch (err) {
    rmSync(temporary, { force: true })
    throw err
  }
}

/** { current: apiUrl | null, hosts: { [apiUrl]: { token, email, dashboardUrl } } } */
function readCredentials() {
  const path = credentialsPath()
  let text
  try {
    if (platform() !== 'win32' && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600)
    text = readFileSync(path, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return { current: null, hosts: {} }
    throw new CliError(`Can't read ${path}: ${err.message}`)
  }
  try {
    const { current, hosts } = JSON.parse(text)
    if (typeof hosts === 'object' && hosts !== null) return { current: typeof current === 'string' ? current : null, hosts }
  } catch {
    // handled below
  }
  throw new CliError(`${path} is damaged. Delete it and run dreamer login.`)
}

function writeCredentials(credentials) {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 })
  writePrivateFile(credentialsPath(), `${JSON.stringify(credentials, null, 2)}\n`)
}

export function saveLogin(apiUrl, login) {
  const credentials = readCredentials()
  credentials.hosts[apiUrl] = login
  credentials.current = apiUrl
  writeCredentials(credentials)
  return credentialsPath()
}

/** Forgets the token for one API. Returns what was stored, or null. */
export function removeLogin(apiUrl) {
  const credentials = readCredentials()
  const removed = credentials.hosts[apiUrl] ?? null
  if (!removed) return null
  delete credentials.hosts[apiUrl]
  if (credentials.current === apiUrl) credentials.current = Object.keys(credentials.hosts)[0] ?? null
  writeCredentials(credentials)
  return removed
}

/** This machine, or a name or address that only exists on a private network. */
function isLocalHost(hostname) {
  if (isIP(hostname) === 4) {
    const [a, b] = hostname.split('.').map(Number)
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  if (hostname.startsWith('[')) return hostname === '[::1]' || /^\[(f[cd]|fe[89ab])/.test(hostname)
  // A name without a dot ("homeserver") can't be a public one.
  return !hostname.includes('.') || /\.(local|lan|internal|home\.arpa)$/.test(hostname)
}

/** https, except on a local network: a token sent over plain http is readable by anyone in between. */
export function normalizeApiUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw usageError(`"${value}" is not a URL`)
  }
  if (url.username || url.password) throw usageError('The API URL must not contain a user name or password')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
    throw usageError(`The API URL must use https (${url.host} is not on your local network)`)
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

/** There is no default: every Dreamer is somebody's own. After the first login the saved address is used. */
export function resolveApiUrl(flag) {
  const explicit = flag ?? process.env.DREAMER_API_URL
  if (explicit) return normalizeApiUrl(explicit)
  const { current } = readCredentials()
  if (current) return normalizeApiUrl(current)
  throw new CliError("Which Dreamer? The address of your API isn't set", {
    exitCode: EXIT.usage,
    code: 'API_URL_REQUIRED',
    hint: 'Run dreamer login --api-url http://localhost:8000 (or your own API address), or set DREAMER_API_URL.',
  })
}

export function checkTokenFormat(value, from) {
  const token = value.trim()
  if (!TOKEN_FORMAT.test(token)) {
    // Never echo what was given: it may be another service's secret.
    throw new CliError(`${from} is not a Dreamer token. Tokens start with dr_ and are 49 characters long.`, {
      exitCode: EXIT.auth,
      code: 'API_TOKEN_INVALID',
    })
  }
  return token
}

/** A stored token is only ever used with the API it was issued by. */
export function findToken(apiUrl) {
  if (process.env.DREAMER_TOKEN) return { token: checkTokenFormat(process.env.DREAMER_TOKEN, 'DREAMER_TOKEN'), fromEnv: true }
  const login = readCredentials().hosts[apiUrl]
  if (login?.token) return { token: login.token, fromEnv: false }
  throw new CliError(`Not signed in to ${apiUrl}`, {
    exitCode: EXIT.auth,
    code: 'NOT_SIGNED_IN',
    hint: 'Run dreamer login. In CI, set DREAMER_TOKEN.',
  })
}
