import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CliError } from './errors.js'
import { githubRepo, repoRoot } from './git.js'

const LINK_FILE = join('.dreamer', 'project.json')
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The nearest .dreamer/project.json, from here up. */
function readLink(cwd) {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const path = join(dir, LINK_FILE)
    if (existsSync(path)) {
      let projectId
      try {
        projectId = JSON.parse(readFileSync(path, 'utf8')).projectId
      } catch {
        // handled below
      }
      if (typeof projectId === 'string' && UUID.test(projectId)) return projectId
      throw new CliError(`${path} is damaged. Run dreamer link again.`)
    }
    if (dirname(dir) === dir) return null
  }
}

/** Only an id and a name: never an API URL, which a cloned repository could use to collect tokens. */
export async function writeLink(cwd, project) {
  const path = join((await repoRoot(cwd)) ?? cwd, LINK_FILE)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify({ projectId: project.id, name: project.name }, null, 2)}\n`)
  return path
}

export function matchProjects(projects, wanted) {
  const text = wanted.toLowerCase()
  const exact = projects.filter((p) => p.id === text || p.slug === text)
  return exact.length ? exact : projects.filter((p) => p.name.toLowerCase() === text || p.repoFullName?.toLowerCase() === text)
}

export const describeProject = (project) => `${project.name} (${project.slug})`

/** The projects this folder could mean: --project, then the link file, then the git remote. */
export async function findCandidates(api, { cwd, wanted, ignoreLink = false }) {
  const { projects } = await api.get('/api/projects')
  if (wanted) {
    const matches = matchProjects(projects, wanted)
    if (!matches.length) throw new CliError(`You have no project called "${wanted}"`, { code: 'PROJECT_NOT_FOUND' })
    return { candidates: matches, projects }
  }

  const linkedId = ignoreLink ? null : readLink(cwd)
  if (linkedId) {
    const linked = projects.find((p) => p.id === linkedId)
    if (linked) return { candidates: [linked], projects }
    throw new CliError('This folder is linked to a project that no longer exists, or belongs to another account', {
      code: 'PROJECT_NOT_FOUND',
      hint: 'Run dreamer link to choose another one.',
    })
  }

  const repo = await githubRepo(cwd)
  return { candidates: repo ? matchProjects(projects.filter((p) => p.repoFullName), repo) : [], projects, repo }
}

export async function resolveProject(api, { cwd, wanted }) {
  const { candidates, repo } = await findCandidates(api, { cwd, wanted })
  if (candidates.length === 1) return candidates[0]
  if (candidates.length > 1) {
    throw new CliError(`Several projects match: ${candidates.map(describeProject).join(', ')}`, {
      code: 'PROJECT_AMBIGUOUS',
      hint: 'Run dreamer link to choose one for this folder, or pass --project <slug>.',
    })
  }
  throw new CliError(repo ? `No Dreamer project deploys ${repo}` : "Can't tell which project this folder belongs to", {
    code: 'PROJECT_NOT_FOUND',
    hint: repo
      ? 'Import the repository in the dashboard first, or run dreamer link to choose a project.'
      : 'Run dreamer link, or pass --project <slug>.',
  })
}
