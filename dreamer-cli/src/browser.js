import { spawn } from 'node:child_process'

/** Opens a web page. No shell is involved, and only http(s) URLs are passed on. */
export function openBrowser(address) {
  const url = new URL(address)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url.href]]
      : process.platform === 'win32'
        ? ['rundll32', ['url.dll,FileProtocolHandler', url.href]]
        : ['xdg-open', [url.href]]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => undefined) // the URL is on screen anyway
  child.unref()
}
