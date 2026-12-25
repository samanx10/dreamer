import { CliError, EXIT } from '../errors.js'
import { drainLogs, followDeployment, isSuccess } from '../follow.js'
import { resolveProject } from '../project.js'
import { dim, formatLogLine, note, out } from '../ui.js'
import { reportFailure } from './deploy.js'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const logs = {
  summary: 'Print the build log of the latest deployment, or of one you name',
  usage: 'dreamer logs [deployment] [-f] [--project <slug>]',
  options: {
    follow: { type: 'boolean', short: 'f', help: 'Keep printing until the deployment finishes' },
  },
  positionals: 1,
  async run({ flags, args, cwd, connect }) {
    const api = await connect()
    const id = args[0] && UUID.test(args[0]) ? args[0] : await findDeployment(api, { cwd, wanted: flags.project, name: args[0] })
    const onLine = (line) => out(flags.json ? JSON.stringify(line) : formatLogLine(line, process.stdout))

    if (!flags.follow) {
      await drainLogs(api, id, { after: 0 }, onLine)
      return
    }
    const deployment = await followDeployment(api, id, { onLine })
    if (!isSuccess(deployment)) {
      reportFailure(deployment)
      return EXIT.failed
    }
  },
}

async function findDeployment(api, { cwd, wanted, name }) {
  const project = await resolveProject(api, { cwd, wanted })
  const { deployments } = await api.get(`/api/projects/${project.id}/deployments?limit=${name ? 50 : 1}`)
  const deployment = name ? deployments.find((d) => d.slug === name) : deployments[0]
  if (!deployment) {
    throw new CliError(name ? `No recent deployment of ${project.name} is called "${name}"` : `${project.name} has no deployments yet`, {
      code: 'DEPLOYMENT_NOT_FOUND',
    })
  }
  if (!name) note(dim(`${project.name} / ${deployment.slug}`))
  return deployment.id
}
