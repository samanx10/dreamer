import { out, outJson, printable } from '../ui.js'

export const whoami = {
  summary: 'Show who you are signed in as and what the token can do',
  usage: 'dreamer whoami',
  options: {},
  async run({ flags, connect }) {
    const api = await connect()
    const { user, token } = await api.get('/api/cli/whoami')
    if (flags.json) return outJson({ apiUrl: api.apiUrl, user, token })
    out(printable(`${user.name} <${user.email}>`, process.stdout))
    out(`Token    ${printable(token.name, process.stdout)}${api.tokenFromEnv ? ' (from DREAMER_TOKEN)' : ''}`)
    out(`Scopes   ${token.scopes.join(', ')}`)
    out(`Expires  ${token.expiresAt ? token.expiresAt.slice(0, 10) : 'never'}`)
    out(`API      ${api.apiUrl}`)
  },
}
