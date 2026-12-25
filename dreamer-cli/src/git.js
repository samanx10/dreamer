import { execFile } from 'node:child_process'

/** Runs git and returns its trimmed output, or null when it fails. Never asks for a password. */
function git(args, { cwd, timeout = 10_000 } = {}) {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-c', 'core.fsmonitor=false', '-c', 'credential.interactive=false', ...args],
      {
        cwd,
        timeout,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes',
        },
      },
      (err, stdout) => resolve(err ? null : stdout.trimEnd())
    )
  })
}

/** "owner/repo" from any GitHub remote form, else null. */
export function parseGithubRemote(remote) {
  const match =
    /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|git:\/\/|[^@/:]+@)?(?:www\.|ssh\.)?github\.com(?::\d+)?[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      remote.trim()
    )
  return match ? `${match[1]}/${match[2]}` : null
}

export const repoRoot = (cwd) => git(['rev-parse', '--show-toplevel'], { cwd })

/** The repository `origin` points at, or the only remote when there's no origin. */
export async function githubRepo(cwd) {
  let url = await git(['remote', 'get-url', 'origin'], { cwd })
  if (!url) {
    const remotes = (await git(['remote'], { cwd }))?.split('\n').filter(Boolean) ?? []
    if (remotes.length === 1) url = await git(['remote', 'get-url', remotes[0]], { cwd })
  }
  return url ? parseGithubRemote(url) : null
}

/**
 * What a deploy of `branch` would leave out. Dreamer builds what is on
 * GitHub, so uncommitted and unpushed work is not part of it.
 */
export async function findUndeployedWork(cwd, branch) {
  const [status, head, current, remoteLine] = await Promise.all([
    git(['status', '--porcelain'], { cwd }),
    git(['rev-parse', 'HEAD'], { cwd }),
    git(['symbolic-ref', '--short', '-q', 'HEAD'], { cwd }),
    // Asks GitHub itself; origin/<branch> may be days old.
    git(['ls-remote', 'origin', `refs/heads/${branch}`], { cwd }),
  ])
  const remoteSha = remoteLine?.split(/\s/)[0] || (await git(['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`], { cwd }))

  const problems = []
  const changed = status ? status.split('\n').length : 0
  if (changed) problems.push(`${changed} uncommitted ${changed === 1 ? 'change' : 'changes'} won't be deployed`)

  if (current && current !== branch) {
    problems.push(`You're on ${current}, but this project deploys ${branch}`)
  } else if (head && remoteSha && head !== remoteSha) {
    const ahead = await git(['rev-list', '--count', `${remoteSha}..HEAD`], { cwd })
    if (ahead === null) problems.push(`${branch} on GitHub has commits you don't have here (git pull)`)
    else if (Number(ahead) > 0) problems.push(`${ahead} ${ahead === '1' ? 'commit' : 'commits'} not pushed to GitHub won't be deployed (git push)`)
    else problems.push(`${branch} on GitHub is ahead of your copy (git pull)`)
  } else if (head && !remoteSha) {
    problems.push(`Couldn't check whether ${branch} is pushed to GitHub`)
  }
  return { problems, head }
}

/** Is this file safe from being committed? null outside a repository. */
export async function gitProtection(cwd, file) {
  if (!(await repoRoot(cwd))) return null
  if ((await git(['ls-files', '--error-unmatch', '--', file], { cwd })) !== null) return 'tracked'
  return (await git(['check-ignore', '-q', '--', file], { cwd })) === null ? 'unignored' : 'ignored'
}
