import { removeLogin, resolveApiUrl } from '../config.js'
import { done, note, outJson, warn } from '../ui.js'

export const logout = {
  summary: 'Forget the token saved on this computer',
  usage: 'dreamer logout',
  options: {},
  async run({ flags }) {
    const apiUrl = resolveApiUrl(flags['api-url'])
    const removed = removeLogin(apiUrl)
    if (flags.json) return outJson({ apiUrl, removed: Boolean(removed) })
    if (!removed) return note(`Not signed in to ${apiUrl}`)
    done(`Signed out of ${apiUrl}`)
    // A token can't manage tokens, not even itself, so this needs the dashboard.
    const where = removed.dashboardUrl ? `${removed.dashboardUrl}/dashboard/account#tokens` : 'Account in the dashboard'
    note(`The token still exists until it expires. To end it now, revoke it: ${where}`)
    if (process.env.DREAMER_TOKEN) warn('DREAMER_TOKEN is still set and will still be used')
  },
}
