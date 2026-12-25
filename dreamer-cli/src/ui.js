import { createInterface } from 'node:readline/promises'
import { usageError } from './errors.js'

/**
 * Results go to stdout, everything else (progress, questions, warnings) to
 * stderr, so `URL=$(dreamer deploy)` and `dreamer whoami --json | jq` work.
 */
const useColor = (stream) => Boolean(stream.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb'

const paint = (code) => (text) => (useColor(process.stderr) ? `\x1b[${code}m${text}\x1b[0m` : text)
export const dim = paint('2')
export const bold = paint('1')
const red = paint('31')
const green = paint('32')
const yellow = paint('33')

export function note(message = '') {
  process.stderr.write(`${message}\n`)
}
export const done = (message) => note(`${green('✓')} ${message}`)
export const warn = (message) => note(`${yellow('!')} ${message}`)
export const fail = (message) => note(`${red('✗')} ${message}`)
export function out(line) {
  process.stdout.write(`${line}\n`)
}
export const outJson = (value) => out(JSON.stringify(value, null, 2))

export const isInteractive = () => Boolean(process.stdin.isTTY && process.stderr.isTTY)

// Terminal commands other than colours: a build can print anything, including
// sequences that write to the clipboard or rename the window.
const OSC_AND_FRIENDS = /\x1b[\]PX^_][\s\S]*?(?:\x07|\x1b\\|$)/g
const CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g
const OTHER_CONTROL = /\x1b(?!\[)[ -/]*[0-~]?|[\x00-\x08\x0b-\x1a\x1c-\x1f\x7f\x80-\x9f]/g
const SGR = /^\x1b\[[0-9;:]*m$/

/** Text from the server, safe to print. Colours stay only when `stream` shows them. */
export function printable(text, stream = process.stderr) {
  const keepColors = useColor(stream)
  let colored = false
  const clean = String(text)
    .replace(OSC_AND_FRIENDS, '')
    .replace(CSI, (sequence) => {
      if (!keepColors || !SGR.test(sequence)) return ''
      colored = true
      return sequence
    })
    .replace(OTHER_CONTROL, '')
  return colored ? `${clean}\x1b[0m` : clean
}

/** One log entry; build output arrives in chunks that may hold several lines. */
export function formatLogLine({ level, message }, stream = process.stdout) {
  const text = printable(message.replace(/\r\n?/g, '\n').replace(/\n+$/, ''), stream)
  if (!useColor(stream)) return text
  const color = { ERROR: '31', WARN: '33', SYSTEM: '1' }[level]
  return color ? `\x1b[${color}m${text}\x1b[0m` : text
}

async function ask(question, signal) {
  const readline = createInterface({ input: process.stdin, output: process.stderr })
  // In raw mode Ctrl+C reaches readline, not the process.
  readline.on('SIGINT', () => process.emit('SIGINT'))
  try {
    return (await readline.question(question, { signal })).trim()
  } finally {
    readline.close()
  }
}

export async function confirm(question, signal) {
  return /^y(es)?$/i.test(await ask(`${question} [y/N] `, signal))
}

export async function choose(question, options, signal) {
  options.forEach((option, index) => note(`  ${index + 1}. ${option}`))
  for (;;) {
    const answer = Number(await ask(`${question} [1-${options.length}] `, signal))
    if (Number.isInteger(answer) && answer >= 1 && answer <= options.length) return answer - 1
  }
}

/** A secret from a pipe, or typed/pasted without showing it. */
export async function readSecret(question, signal) {
  const { stdin } = process
  stdin.setEncoding('utf8')
  if (!stdin.isTTY) {
    let text = ''
    for await (const chunk of stdin) {
      text += chunk
      if (text.length > 4096) throw usageError('That is too long to be a token')
    }
    return text.trim()
  }

  // Echo goes off before the question shows, so a fast paste can't appear on screen.
  stdin.setRawMode(true)
  stdin.resume()
  process.stderr.write(question)
  let onData
  let onAbort
  try {
    return await new Promise((resolve, reject) => {
      let text = ''
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
      onData = (chunk) => {
        // Pasting may arrive wrapped in "bracketed paste" markers.
        for (const char of chunk.replace(/\x1b\[20[01]~/g, '')) {
          if (char === '\r' || char === '\n') return resolve(text.trim())
          if (char === '\x03' || char === '\x04') return process.emit('SIGINT')
          if (char === '\x7f' || char === '\b') text = text.slice(0, -1)
          else text += char
        }
      }
      stdin.on('data', onData)
    })
  } finally {
    signal.removeEventListener('abort', onAbort)
    stdin.off('data', onData)
    stdin.setRawMode(false)
    stdin.pause()
    process.stderr.write('\n')
  }
}
