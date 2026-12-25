/** Exit codes. Documented in the CLI docs; scripts rely on them. */
export const EXIT = { ok: 0, failed: 1, usage: 2, auth: 3, interrupted: 130 }

/** An expected problem: the message is shown as is, without a stack trace. */
export class CliError extends Error {
  constructor(message, { exitCode = EXIT.failed, code = 'ERROR', hint } = {}) {
    super(message)
    this.exitCode = exitCode
    this.code = code
    this.hint = hint
  }
}

export const usageError = (message) => new CliError(message, { exitCode: EXIT.usage, code: 'USAGE' })
