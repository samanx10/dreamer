import { sleep, UnavailableError } from './api.js'
import { CliError } from './errors.js'
import { dim, note } from './ui.js'

const POLL_MS = 1500
const MAX_BACKOFF_MS = 15_000
const GIVE_UP_AFTER_MS = 5 * 60_000
/** The last lines can be stored a moment after the final status. */
const SETTLE_MS = 1000
const PAGE = 1000

const IN_PROGRESS = new Set(['QUEUED', 'LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING'])
export const isFinished = (deployment) => !IN_PROGRESS.has(deployment.status)
/** READY: built fine, but a newer deployment is the live one. */
export const isSuccess = (deployment) => ['RUNNING', 'READY', 'SLEEPING', 'WAKING'].includes(deployment.status)

/** Hands every stored line after `cursor.after` to onLine, in order. */
export async function drainLogs(api, deploymentId, cursor, onLine) {
  for (;;) {
    const { logs } = await api.request('GET', `/api/deployments/${deploymentId}/logs?after=${cursor.after}&limit=${PAGE}`)
    for (const line of logs) {
      onLine(line)
      cursor.after = line.sequence
    }
    if (logs.length < PAGE) return
  }
}

/**
 * Follows a deployment until it finishes and returns it. It asks for lines
 * after the last one seen, so a dropped connection never loses or repeats one.
 */
export async function followDeployment(api, deploymentId, { onLine, onStatus }) {
  const cursor = { after: 0 }
  let status = null
  let failingSince = null
  let backoff = 1000

  for (;;) {
    try {
      // Status first: once it says finished, the lines read next are the last.
      const { deployment } = await api.request('GET', `/api/deployments/${deploymentId}`)
      if (deployment.status !== status) {
        status = deployment.status
        onStatus?.(deployment)
      }
      await drainLogs(api, deploymentId, cursor, onLine)
      if (failingSince !== null) {
        note(dim('Reconnected.'))
        failingSince = null
        backoff = 1000
      }
      if (isFinished(deployment)) {
        await sleep(SETTLE_MS, api.signal)
        await drainLogs(api, deploymentId, cursor, onLine)
        return deployment
      }
      await sleep(POLL_MS, api.signal)
    } catch (err) {
      if (!(err instanceof UnavailableError)) throw err
      if (failingSince === null) {
        failingSince = Date.now()
        note(dim(`${err.message}. Trying again…`))
      } else if (Date.now() - failingSince > GIVE_UP_AFTER_MS) {
        throw new CliError(`${err.message}. Gave up after 5 minutes; the deployment itself continues.`, {
          code: err.code,
          hint: `Pick it up again with dreamer logs -f ${deploymentId}`,
        })
      }
      await sleep(Math.max(backoff, err.retryAfterMs), api.signal)
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
    }
  }
}
