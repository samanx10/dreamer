import { parseArgs } from 'node:util'
import { Api } from './api.js'
import { deploy } from './commands/deploy.js'
import { env } from './commands/env.js'
import { link } from './commands/link.js'
import { login } from './commands/login.js'
import { logout } from './commands/logout.js'
import { logs } from './commands/logs.js'
import { whoami } from './commands/whoami.js'
import { findToken, resolveApiUrl } from './config.js'
import { CliError, EXIT } from './errors.js'
import { dim, fail, note, out, outJson, printable } from './ui.js'
import { VERSION } from './version.js'

const COMMANDS = { login, logout, whoami, link, deploy, logs, env }

const COMMON_OPTIONS = {
  project: { type: 'string', short: 'p', help: 'Project slug, name or id, instead of the one this folder belongs to' },
  json: { type: 'boolean', help: 'Print the result as JSON' },
  'api-url': { type: 'string', help: 'Address of your Dreamer API, e.g. http://localhost:8000 (also DREAMER_API_URL)' },
  help: { type: 'boolean', short: 'h', help: 'Show this help' },
}

function rows(entries) {
  const width = Math.max(...entries.map(([name]) => name.length)) + 3
  return entries.map(([name, text]) => `  ${name.padEnd(width)}${text}`).join('\n')
}

function generalHelp() {
  return `Deploy to your self-hosted Dreamer from the terminal.

Usage: dreamer <command> [options]

Commands:
${rows(Object.entries(COMMANDS).map(([name, command]) => [name === 'env' ? 'env pull' : name, command.summary]))}

Run dreamer <command> --help for its options.

Sign in once with the address of your API; it is remembered:
  dreamer login --api-url http://localhost:8000

In CI, set DREAMER_API_URL and DREAMER_TOKEN instead of signing in.`
}

function commandHelp(command) {
  const options = Object.entries({ ...command.options, ...COMMON_OPTIONS })
  return `${command.summary}.

Usage: ${command.usage}

Options:
${rows(options.map(([name, { short, type, help }]) => [`${short ? `-${short}, ` : '    '}--${name}${type === 'string' ? ' <value>' : ''}`, help]))}`
}

function parse(command, argv) {
  const options = Object.fromEntries(
    Object.entries({ ...command.options, ...COMMON_OPTIONS }).map(([name, { type, short }]) => [name, short ? { type, short } : { type }])
  )
  // Arguments are visible to every process on the machine and stay in the
  // shell history. The value is not repeated in the message.
  if (argv.some((arg) => /^--token(=|$)/.test(arg) || arg.startsWith('dr_'))) {
    throw new CliError("Don't put a token on the command line: other programs can read it there", {
      exitCode: EXIT.usage,
      code: 'USAGE',
      hint: 'Use DREAMER_TOKEN, or dreamer login --with-token. If this one is real, revoke it.',
    })
  }
  try {
    const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true })
    if (positionals.length > (command.positionals ?? 0)) throw new Error(`Unexpected argument "${positionals.at(-1)}"`)
    return { flags: values, args: positionals }
  } catch (err) {
    throw new CliError(err.message, { exitCode: EXIT.usage, code: 'USAGE', hint: `Usage: ${command.usage}` })
  }
}

export async function main(argv) {
  const interrupt = new AbortController()
  const onSignal = () => {
    if (interrupt.signal.aborted) process.exit(EXIT.interrupted) // pressed twice
    interrupt.abort(new DOMException('Interrupted', 'AbortError'))
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  // `dreamer logs | head` closes the pipe early. That is not an error.
  process.stdout.on('error', (err) => process.exit(err.code === 'EPIPE' ? EXIT.ok : EXIT.failed))

  const json = argv.includes('--json')
  try {
    const [name, ...rest] = argv
    if (name === '--version' || name === '-v') return out(VERSION), EXIT.ok
    if (!name || name === 'help' || name === '--help' || name === '-h') return out(generalHelp()), EXIT.ok

    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null
    if (!command) throw new CliError(`There is no command "${name}"`, { exitCode: EXIT.usage, code: 'USAGE', hint: 'Run dreamer --help' })
    const { flags, args } = parse(command, rest)
    if (flags.help) return out(commandHelp(command)), EXIT.ok

    const { signal } = interrupt
    const connect = async () => {
      const apiUrl = resolveApiUrl(flags['api-url'])
      const { token, fromEnv } = findToken(apiUrl)
      return new Api({ apiUrl, token, tokenFromEnv: fromEnv, signal })
    }
    return (await command.run({ flags, args, cwd: process.cwd(), signal, connect })) ?? EXIT.ok
  } catch (err) {
    if (interrupt.signal.aborted) return EXIT.interrupted
    const expected = err instanceof CliError
    if (json) outJson({ error: { code: expected ? err.code : 'INTERNAL', message: err.message } })
    fail(printable(err.message))
    if (err.hint) note(dim(printable(err.hint)))
    if (!expected && process.env.DREAMER_DEBUG) note(err.stack)
    return expected ? err.exitCode : EXIT.failed
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
  }
}
