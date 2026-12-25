import { CliError, EXIT } from '../errors.js'
import { followDeployment, isSuccess } from '../follow.js'
import { findUndeployedWork, githubRepo } from '../git.js'
import { resolveProject } from '../project.js'
import { bold, confirm, dim, done, fail, formatLogLine, isInteractive, note, out, outJson, printable, warn } from '../ui.js'

const PHASES = {
  QUEUED: 'Queued',
  LAUNCHING: 'Starting the build',
  BUILDING: 'Building',
  UPLOADING: 'Uploading',
  STARTING: 'Starting the app',
}

export const deploy = {
  summary: 'Deploy the production branch from GitHub and follow the build',
  usage: 'dreamer deploy [--project <slug>] [--yes] [--no-wait]',
  options: {
    yes: { type: 'boolean', short: 'y', help: "Don't ask when local work isn't on GitHub" },
    'no-wait': { type: 'boolean', help: "Start the deployment and don't follow it" },
  },
  async run({ flags, cwd, signal, connect }) {
    const api = await connect()
    const project = await resolveProject(api, { cwd, wanted: flags.project })
    const branch = project.defaultBranch
    note(`Deploying ${bold(printable(project.name))}: the newest commit of ${bold(printable(branch))} on GitHub`)

    let head = null
    // Only when this folder is that repository; with --project it may be anything.
    if (project.repoFullName && (await githubRepo(cwd))?.toLowerCase() === project.repoFullName.toLowerCase()) {
      const work = await findUndeployedWork(cwd, branch)
      head = work.head
      work.problems.forEach((problem) => warn(problem))
      if (work.problems.length && !flags.yes && isInteractive() && !(await confirm('Deploy anyway?', signal))) {
        throw new CliError('Nothing was deployed', { code: 'NOT_CONFIRMED' })
      }
    }

    const { deployment: started } = await api.post(`/api/projects/${project.id}/deployments`)
    if (flags['no-wait']) {
      if (flags.json) return outJson({ deployment: started })
      done(`Started ${started.slug}. Follow it with: dreamer logs -f ${started.id}`)
      return
    }

    let deployment
    try {
      deployment = await followDeployment(api, started.id, {
        onStatus: ({ status }) => PHASES[status] && note(dim(`— ${PHASES[status]}`)),
        onLine: (line) => note(formatLogLine(line, process.stderr)),
      })
    } catch (err) {
      if (signal.aborted) note(`\nStopped following. The deployment continues: dreamer logs -f ${started.id}`)
      throw err
    }
    return report(deployment, { head, json: flags.json })
  },
}

function report(deployment, { head, json }) {
  if (json) outJson({ deployment })
  if (!isSuccess(deployment)) {
    reportFailure(deployment)
    return EXIT.failed
  }

  const commit = deployment.commitHash
    ? `${deployment.commitHash.slice(0, 7)}${deployment.commitMessage ? ` ${printable(deployment.commitMessage.split('\n')[0])}` : ''}`
    : deployment.slug
  if (head && deployment.commitHash && !head.startsWith(deployment.commitHash)) {
    warn(`This is not the commit you have checked out (${head.slice(0, 7)})`)
  }
  if (deployment.status === 'READY') {
    done(`Built ${commit}, but a newer deployment is live`)
    return EXIT.ok
  }
  done(`Live: ${commit}`)
  if (!json && deployment.url) out(printable(deployment.url, process.stdout))
  return EXIT.ok
}

export function reportFailure(deployment) {
  if (deployment.status === 'CANCELLED' || deployment.status === 'STOPPED') {
    fail(`The deployment was ${deployment.status.toLowerCase()}`)
    return
  }
  const step = deployment.errorStep ? ` at the ${printable(deployment.errorStep)} step` : ''
  fail(`The deployment failed${step}${deployment.errorMessage ? `: ${printable(deployment.errorMessage)}` : ''}`)
}
