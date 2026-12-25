import { CliError, EXIT } from './errors.js'
import { VERSION } from './version.js'

const TIMEOUT_MS = 30_000

/** The API couldn't be reached, or is briefly unable to answer. Safe to try again for reads. */
export class UnavailableError extends CliError {
  constructor(message, retryAfterMs = 0) {
    super(message, { code: 'API_UNAVAILABLE' })
    this.retryAfterMs = retryAfterMs
  }
}

/** Waits, or rejects as soon as Ctrl+C is pressed. */
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export class Api {
  constructor({ apiUrl, token = null, tokenFromEnv = false, signal }) {
    this.apiUrl = apiUrl
    this.token = token
    this.tokenFromEnv = tokenFromEnv
    this.signal = signal
  }

  /** Reads are tried three times; a POST is sent once, because a deploy must not start twice. */
  async get(path) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.request('GET', path)
      } catch (err) {
        if (!(err instanceof UnavailableError) || attempt === 2 || err.retryAfterMs > 10_000) throw err
        await sleep(err.retryAfterMs || 500 * 2 ** attempt, this.signal)
      }
    }
  }

  post(path, body = {}) {
    return this.request('POST', path, body)
  }

  async request(method, path, body) {
    const headers = { Accept: 'application/json', 'User-Agent': `dreamer-cli/${VERSION} node/${process.versions.node} ${process.platform}` }
    if (this.token) headers.Authorization = `Bearer ${this.token}`
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    let res
    let text
    try {
      res = await fetch(`${this.apiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual', // the token must not follow a redirect to another host
        signal: AbortSignal.any([this.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      })
      text = await res.text()
    } catch (err) {
      this.signal.throwIfAborted()
      const reason = err.name === 'TimeoutError' ? 'it took too long to answer' : (err.cause?.code ?? err.message)
      throw new UnavailableError(`Couldn't reach ${this.apiUrl} (${reason})`)
    }

    let data = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        if (res.ok) throw new CliError(`${this.apiUrl} doesn't answer like the Dreamer API. Check the API URL.`)
      }
    }
    if (res.ok) return data
    throw this.toError(res, data)
  }

  toError(res, data) {
    const message = data?.error ?? `The API answered with status ${res.status}`
    const code = data?.code ?? `HTTP_${res.status}`

    if (res.status >= 300 && res.status < 400) {
      return new CliError(`${this.apiUrl} redirects somewhere else. Use the API's final URL.`, { code })
    }
    if (res.status === 429) {
      const seconds = Number(res.headers.get('retry-after')) || 0
      const err = new UnavailableError(message, Math.max(seconds, 1) * 1000)
      err.code = code
      return err
    }
    if (res.status >= 502 && res.status <= 504 && code.startsWith('HTTP_')) return new UnavailableError(message)
    if (res.status === 401) {
      return new CliError(message, {
        code,
        exitCode: EXIT.auth,
        hint: this.tokenFromEnv ? 'Replace the token in DREAMER_TOKEN.' : 'Run dreamer login.',
      })
    }
    if (code === 'INSUFFICIENT_SCOPE') {
      return new CliError(message, {
        code,
        exitCode: EXIT.auth,
        hint: this.tokenFromEnv
          ? 'Create a token with that scope in Account and put it in DREAMER_TOKEN.'
          : 'Run dreamer login again and turn that scope on in the browser.',
      })
    }
    const reference = res.status >= 500 && data?.requestId ? ` (request ${data.requestId})` : ''
    return new CliError(`${message}${reference}`, { code })
  }
}
