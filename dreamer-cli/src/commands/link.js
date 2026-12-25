import { relative } from 'node:path'
import { CliError, usageError } from '../errors.js'
import { describeProject, findCandidates, writeLink } from '../project.js'
import { choose, done, isInteractive, outJson, printable } from '../ui.js'

export const link = {
  summary: 'Choose which project this folder deploys',
  usage: 'dreamer link [project]',
  options: {},
  positionals: 1,
  async run({ flags, args, cwd, signal, connect }) {
    if (args[0] && flags.project) throw usageError('Name the project once')
    const api = await connect()
    const { candidates, projects } = await findCandidates(api, { cwd, wanted: args[0] ?? flags.project, ignoreLink: true })
    const options = candidates.length ? candidates : projects
    if (!options.length) throw new CliError('You have no projects yet. Import a repository in the dashboard first.', { code: 'PROJECT_NOT_FOUND' })

    let project = candidates.length === 1 ? candidates[0] : null
    if (!project) {
      if (!isInteractive()) throw usageError(`Name the project: dreamer link <slug>. Yours: ${options.map((p) => p.slug).join(', ')}`)
      project = options[await choose('Which project?', options.map((p) => printable(describeProject(p))), signal)]
    }

    const path = await writeLink(cwd, project)
    if (flags.json) return outJson({ project: { id: project.id, name: project.name, slug: project.slug }, file: path })
    done(`Linked to ${printable(describeProject(project))} in ${relative(cwd, path) || path}`)
  },
}
