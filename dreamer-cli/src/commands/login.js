import { hostname } from 'node:os'
import { Api, sleep, UnavailableError } from '../api.js'
import { openBrowser } from '../browser.js'
import { checkTokenFormat, resolveApiUrl, saveLogin } from '../config.js'
import { CliError, EXIT, usageError } from '../errors.js'
import { bold, dim, done, isInteractive, note, outJson, printable, readSecret, warn } from '../ui.js'

export const login = {
  summary: 'Sign in with your browser, or with a token',
  usage: 'dreamer login [--api-url <url>] [--no-browser] [--with-token]',
  options: {
    'no-browser': { type: 'boolean', help: "Print the link, don't open it" },
    'with-token': { type: 'boolean', help: 'Read a token from standard input, or paste it without showing it' },
  },
  async run({ flags, signal }) {
    const apiUrl = resolveApiUrl(flags['api-url'])
    const anonymous = new Api({ apiUrl, signal })

    let token
    let dashboardUrl
    if (flags['with-token']) {
      token = checkTokenFormat(await readSecret('Paste your token (it stays hidden): ', signal), 'That')
    } else {
      if (!isInteractive() && !flags['no-browser']) {
        throw usageError('There is no terminal to sign in from. Set DREAMER_TOKEN, or pipe a token into dreamer login --with-token')
      }
      ;({ token, dashboardUrl } = await approveInBrowser(anonymous, flags['no-browser'], signal))
    }

    const { user, token: details } = await new Api({ apiUrl, token, signal }).get('/api/cli/whoami')
    const path = saveLogin(apiUrl, { token, email: user.email, dashboardUrl })

    if (flags.json) return outJson({ apiUrl, user, token: details })
    done(`Signed in as ${bold(printable(user.email))}`)
    note(dim(`Token saved in ${path}`))
    if (!details.scopes.includes('env:reveal')) note(dim("This token can't read secret values, so dreamer env pull won't work with it."))
    if (process.env.DREAMER_TOKEN) warn('DREAMER_TOKEN is set and is used instead of this sign-in')
  },
}

async function approveInBrowser(api, noBrowser, signal) {
  const deviceName = hostname().replace(/[^\x20-\x7e]/g, '').trim().slice(0, 64) || 'Unnamed device'
  const request = await api.post('/api/cli/login', { deviceName })
  const page = new URL(request.verificationUrl)

  note(`Your code: ${bold(printable(request.userCode))}`)
  note(`Type it at ${page.href}`)
  // Over SSH the browser would open on the wrong machine.
  if (!noBrowser && !process.env.SSH_CONNECTION) openBrowser(page.href)
  note(dim('Waiting for you to approve it in the browser…'))

  const deadline = Date.now() + request.expiresInSeconds * 1000
  while (Date.now() < deadline) {
    await sleep(request.pollIntervalSeconds * 1000, signal)
    let answer
    try {
      answer = await api.post('/api/cli/login/token', { deviceCode: request.deviceCode })
    } catch (err) {
      if (!(err instanceof UnavailableError)) throw err
      await sleep(err.retryAfterMs, signal)
      continue
    }
    if (answer.status === 'approved') return { token: answer.token, dashboardUrl: page.origin }
    if (answer.status === 'denied') throw new CliError('The sign-in was refused in the browser', { exitCode: EXIT.auth, code: 'LOGIN_DENIED' })
    if (answer.status === 'expired') break
  }
  throw new CliError('The code expired before it was approved', { exitCode: EXIT.auth, code: 'LOGIN_EXPIRED', hint: 'Run dreamer login again.' })
}
