const { spawn } = require('child_process')
const os = require('os')
const path = require('path')
const fs = require('fs')
const { publishLog, publishStatus } = require('./redis')
const { isValidBranchName, isValidCommitHash } = require('./git-refs')

const GIT_REPOSITORY_URL = process.env.GIT_REPOSITORY_URL
const BRANCH = process.env.BRANCH || 'main'
// Set only for rollbacks — checkout this exact commit instead of branch HEAD.
const COMMIT_HASH = process.env.COMMIT_HASH
// Subdirectory of the clone containing this project's package.json
// (monorepo support; empty string = repo root).
const ROOT_DIRECTORY = (process.env.ROOT_DIRECTORY || '').replace(/^["']|["']$/g, '')
const NETRC_PATH = path.join(os.homedir(), '.netrc')

/**
 * Private repos: GIT_ACCESS_TOKEN is written to ~/.netrc rather than
 * embedded in the clone URL — if git ever echoes the URL it operates on
 * (it does, on several error paths), the echo is always the plain URL,
 * never one with a token baked in.
 */
function writeNetrcIfNeeded() {
    if (!process.env.GIT_ACCESS_TOKEN) return
    fs.writeFileSync(
        NETRC_PATH,
        `machine github.com\nlogin x-access-token\npassword ${process.env.GIT_ACCESS_TOKEN}\n`,
        { mode: 0o600 }
    )
}

/**
 * Scrubbed right after clone AND again in finally — without the early call,
 * the token would sit on disk through the entire npm install/build, where
 * any malicious package's postinstall could read it.
 */
function scrubNetrc() {
    fs.rm(NETRC_PATH, { force: true }, () => {})
}


/**
 * Runs git with an argv ARRAY — no shell, so BRANCH / COMMIT_HASH /
 * GIT_REPOSITORY_URL can never be read as shell syntax. stderr streams to
 * the deployment log; resolves with git's exit code (-1 if git couldn't
 * start), never rejects.
 */
function runGit(args, { captureStdout = false, logStderr = true } = {}) {
    return new Promise((resolve) => {
        const p = spawn('git', args, { stdio: ['ignore', captureStdout ? 'pipe' : 'ignore', 'pipe'] })
        let stdout = ''
        let settled = false
        const finish = (code) => {
            if (settled) return
            settled = true
            resolve({ code, stdout })
        }

        if (captureStdout) p.stdout.on('data', (data) => (stdout += data.toString()))
        // Safe to publish verbatim — credentials come from ~/.netrc, never
        // the command line or URL, so git's output can't contain the token.
        p.stderr.on('data', (data) => {
            if (logStderr) publishLog(data.toString(), 'WARN', 'platform')
        })
        p.on('error', (err) => {
            publishLog(`Failed to run git: ${err.message}`, 'ERROR', 'platform')
            finish(-1)
        })
        p.on('close', (code) => finish(code))
    })
}

/** Tags an error so script.js reports it as errorStep 'clone' / errorCode CLONE_FAILED. */
function cloneError(message) {
    const error = new Error(message)
    error.step = 'clone'
    error.errorCode = 'CLONE_FAILED'
    return error
}

/** Reported as ROOT_DIR_INVALID, so the dashboard can point at the Root directory setting. */
function rootDirError(message) {
    const error = new Error(message)
    error.step = 'build'
    error.errorCode = 'ROOT_DIR_INVALID'
    return error
}

// Outside /home/app on purpose: npm and Node look for package.json and
// node_modules in every parent folder, and would find build-engine's own.
const targetPath = '/home/build/output'

async function runClone() {
    if (!GIT_REPOSITORY_URL) {
        throw cloneError(
            'GIT_REPOSITORY_URL is not set — pass it as an env var (e.g. docker run -e GIT_REPOSITORY_URL=<url> ...)'
        )
    }
    if (!isValidBranchName(BRANCH)) {
        throw cloneError(`Refusing to clone: "${BRANCH}" is not a valid branch name`)
    }

    // `--` ends option parsing, so even a URL starting with `-` is taken as
    // the repository argument, never as a git option.
    const { code } = await runGit(['clone', '--branch', BRANCH, '--single-branch', '--', GIT_REPOSITORY_URL, targetPath])

    if (code !== 0) {
        // GitHub returns the same 404 for "doesn't exist" and "no
        // access" — this message can't tell those apart either.
        throw cloneError(
            `git clone exited with code ${code} — check the repository URL and branch, and (for private repos) that your GitHub connection still has access`
        )
    }
}

/**
 * --single-branch (no --depth) still fetches the branch's FULL history, so
 * any previously-deployed commit stays checkoutable unless it was removed
 * from the branch's history by a force-push/rebase.
 */
async function runCheckoutIfPinned() {
    if (!COMMIT_HASH) return
    if (!isValidCommitHash(COMMIT_HASH)) {
        throw cloneError(`Refusing to check out "${COMMIT_HASH}" — not a valid commit hash`)
    }

    const { code } = await runGit(['-C', targetPath, 'checkout', COMMIT_HASH])
    if (code !== 0) {
        throw cloneError(
            `Could not check out commit ${COMMIT_HASH} on branch "${BRANCH}" — it may no longer be reachable on this branch (e.g. a force-push or rebase since this rollback target was originally deployed)`
        )
    }
}

/**
 * Best-effort — a missing commit hash must never fail a build. %x1f is the
 * delimiter because commit messages can legally contain ':' or '|'.
 */
async function getCommitInfo() {
    const { code, stdout } = await runGit(['-C', targetPath, 'log', '-1', '--format=%H%x1f%s%x1f%an'], {
        captureStdout: true,
        logStderr: false,
    })
    if (code !== 0) return null
    const [hash, message, author] = stdout.trim().split('\x1f')
    return hash ? { hash, message, author } : null
}

/**
 * Resolves where install/build should run — the clone root, or a
 * subdirectory for monorepo projects.
 *
 * The prefix check after path.join is a path-traversal guard:
 * ROOT_DIRECTORY originates from user input, and path.join will happily
 * resolve '../../etc' outside targetPath. Refusing out-of-bounds paths
 * outright (rather than sanitizing strings) is the robust guarantee — this
 * container briefly holds a live GitHub token on disk.
 */
function getBuildContextPath() {
    if (!ROOT_DIRECTORY) return targetPath

    const resolved = path.join(targetPath, ROOT_DIRECTORY)
    const normalizedTarget = path.normalize(targetPath + path.sep)

    if (!path.normalize(resolved + path.sep).startsWith(normalizedTarget)) {
        throw rootDirError(`Invalid root directory "${ROOT_DIRECTORY}" — resolves outside the cloned repository`)
    }
    // Without this, install runs in a missing cwd and fails as "exited with code -2".
    if (!fs.statSync(resolved, { throwIfNoEntry: false })?.isDirectory()) {
        throw rootDirError(`Root directory "${ROOT_DIRECTORY}" does not exist in the repository on branch "${BRANCH}"`)
    }

    return resolved
}

module.exports = { writeNetrcIfNeeded, scrubNetrc, runClone, runCheckoutIfPinned, getCommitInfo, getBuildContextPath, targetPath }