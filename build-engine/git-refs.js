/**
 * Validators for the git inputs this container receives as env vars
 * (BRANCH, COMMIT_HASH). They're passed to git as separate argv entries
 * (never through a shell — see clone-repo.js), but a value starting with
 * `-` would still be read as an OPTION by git, so they're checked first.
 * Mirrors api-server's src/lib/git-refs.ts, which rejects the same values
 * at the API boundary; this copy is the last line of defence.
 */

// Abbreviated (7) up to full (40) SHA-1, lowercase hex only.
const COMMIT_HASH_RE = /^[0-9a-f]{7,40}$/

function isValidCommitHash(hash) {
    return typeof hash === 'string' && COMMIT_HASH_RE.test(hash)
}

// ASCII control chars, space, and the characters git forbids in ref names.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_BRANCH_CHARS_RE = /[\x00-\x20\x7f~^:?*[\\]/

/**
 * `git check-ref-format --branch` rules, plus a leading `-` ban (so a
 * branch can never be parsed as a git option).
 */
function isValidBranchName(name) {
    if (typeof name !== 'string' || name.length === 0 || name.length > 255) return false
    if (name.startsWith('-') || name === '@') return false
    if (FORBIDDEN_BRANCH_CHARS_RE.test(name)) return false
    if (name.includes('..') || name.includes('@{') || name.includes('//')) return false
    if (name.startsWith('/') || name.endsWith('/') || name.endsWith('.')) return false
    return name.split('/').every((part) => !part.startsWith('.') && !part.endsWith('.lock'))
}

module.exports = { isValidCommitHash, isValidBranchName }
