import { existsSync, lstatSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { writePrivateFile } from '../config.js'
import { formatDotenv } from '../dotenv.js'
import { CliError, EXIT, usageError } from '../errors.js'
import { gitProtection } from '../git.js'
import { resolveProject } from '../project.js'
import { confirm, dim, done, isInteractive, note, outJson, printable, warn } from '../ui.js'

const ENVIRONMENTS = ['development', 'preview', 'production']
/** The API reveals this many secrets per project every 15 minutes (REVEAL_QUOTA_MAX). */
const REVEAL_LIMIT = 30

export const env = {
  summary: 'Write environment variables to a local file',
  usage: 'dreamer env pull [file] [--environment <name>] [--only KEY,KEY] [--force]',
  options: {
    environment: { type: 'string', short: 'e', help: 'development (default), preview or production' },
    only: { type: 'string', help: 'Only these keys, separated by commas' },
    force: { type: 'boolean', help: 'Replace the file if it exists' },
  },
  positionals: 2,
  async run({ flags, args, cwd, signal, connect }) {
    if (args[0] !== 'pull') throw usageError('Did you mean dreamer env pull?')
    const environment = (flags.environment ?? 'development').toLowerCase()
    if (!ENVIRONMENTS.includes(environment)) throw usageError(`--environment is one of ${ENVIRONMENTS.join(', ')}`)
    const file = resolve(cwd, args[1] ?? '.env.local')
    const folder = dirname(file)
    if (!existsSync(folder)) throw new CliError(`The folder ${folder} doesn't exist`)

    // Everything that can stop this is checked before a secret leaves the server.
    const exists = lstatSync(file, { throwIfNoEntry: false })
    if (exists && !exists.isFile()) throw new CliError(`${file} is not a regular file`)
    if (exists && !flags.force) {
      const question = `${basename(file)} exists. Replace it, including anything you added by hand?`
      if (!isInteractive()) throw new CliError(`${file} already exists`, { code: 'FILE_EXISTS', hint: 'Pass --force to replace it, or name another file.' })
      if (!(await confirm(question, signal))) throw new CliError('Nothing was written', { code: 'NOT_CONFIRMED' })
    }

    const api = await connect()
    const project = await resolveProject(api, { cwd, wanted: flags.project })
    const { token } = await api.get('/api/cli/whoami')
    if (!token.scopes.includes('env:reveal')) throw api.toError({ status: 403, headers: new Headers() }, {
      error: "This token can't read secret values (scope env:reveal)",
      code: 'INSUFFICIENT_SCOPE',
    })

    let { envVariables: variables } = await api.get(`/api/projects/${project.id}/env-variables?environment=${environment.toUpperCase()}`)
    if (flags.only) {
      const keys = flags.only.split(',').map((key) => key.trim()).filter(Boolean)
      const missing = keys.filter((key) => !variables.some((v) => v.key === key))
      if (missing.length) throw new CliError(`Not set for ${environment}: ${missing.join(', ')}`, { code: 'ENV_VARIABLE_NOT_FOUND' })
      variables = variables.filter((v) => keys.includes(v.key))
    }
    if (!variables.length) throw new CliError(`${project.name} has no variables for ${environment}`, { code: 'ENV_VARIABLE_NOT_FOUND' })

    const secrets = variables.filter((v) => v.isSecret).length
    if (secrets > REVEAL_LIMIT) {
      throw new CliError(`${secrets} secrets, but Dreamer reveals at most ${REVEAL_LIMIT} per project every 15 minutes`, {
        code: 'REVEAL_RATE_LIMITED',
        hint: 'Pull them in parts, each into its own file, with --only KEY,KEY',
      })
    }

    const values = []
    for (const variable of variables) {
      const value = variable.isSecret ? (await api.post(`/api/env-variables/${variable.id}/reveal`)).value : variable.value
      values.push({ key: variable.key, value: value ?? '' })
    }
    const { text, unsupported } = formatDotenv(values)
    if (unsupported.length) {
      throw new CliError(`These values can't be written to a .env file: ${unsupported.join(', ')}`, { exitCode: EXIT.failed, code: 'UNSUPPORTED_VALUE' })
    }
    writePrivateFile(file, text)

    const protection = await gitProtection(folder, file)
    if (flags.json) return outJson({ file, environment, keys: values.map((v) => v.key), gitignored: protection === null ? null : protection === 'ignored' })
    done(`Wrote ${values.length} ${values.length === 1 ? 'variable' : 'variables'} of ${printable(project.name)} (${environment}) to ${file}`)
    if (protection === 'tracked') warn(`${basename(file)} is tracked by git. Remove it with git rm --cached before you commit, or these secrets end up in the history.`)
    if (protection === 'unignored') warn(`${basename(file)} is not in .gitignore. Add it before you commit.`)
    const expanded = values.filter((v) => v.value.includes('$')).map((v) => v.key)
    if (expanded.length) note(dim(`Next.js and Vite expand $ in .env files. If one of these reads wrong, escape it as \\$: ${expanded.join(', ')}`))
  },
}
