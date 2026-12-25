const fs = require('fs')
const path = require('path')

const DEFAULT_INSTALL = 'npm ci --legacy-peer-deps'
const DEFAULT_BUILD = 'npm run build'
const DEFAULT_OUTPUT = 'dist'

// Exactly a package manager's plain install, flags allowed ("npm install",
// "pnpm install --frozen-lockfile"). Anything longer is the user's own script.
const PLAIN_INSTALL = /^(?:npm (?:ci|i|install)|pnpm (?:i|install)|yarn(?: install)?|bun (?:i|install))(?: --?[\w-]+(?:=[\w./-]+)?)*$/

/** Is there a package.json in `dir` or a parent, without leaving the clone? */
function hasPackageJsonAbove(dir, repoRoot) {
    for (let current = dir; ; current = path.dirname(current)) {
        if (fs.existsSync(path.join(current, 'package.json'))) return true
        if (current === repoRoot || current === path.dirname(current)) return false
    }
}

/** `npm run build` can only fail when the package.json has no build script. */
function hasBuildScript(dir) {
    try {
        return Boolean(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))?.scripts?.build)
    } catch {
        return true // unreadable: let npm report it
    }
}

/**
 * What a STATIC build runs. `null` for install or build means "skip it".
 *
 * A folder with no package.json has nothing to install and no build script, so
 * the npm defaults don't apply: it is served as it is. Commands the user set
 * still run. The one exception is a plain package manager install in a
 * repository with no package.json at all. It can't do anything, and projects
 * imported before this change have "npm install" stored by the framework
 * detector, not by choice.
 *
 * With a package.json but no build script (and no build command set), the
 * install runs and the files are served as they are.
 */
function planStaticBuild({ installCommand, buildCommand, outputDirectory, contextPath, repoRoot }) {
    if (fs.existsSync(path.join(contextPath, 'package.json'))) {
        const build = buildCommand || (hasBuildScript(contextPath) ? DEFAULT_BUILD : null)
        return {
            install: installCommand || DEFAULT_INSTALL,
            build,
            output: outputDirectory || (build ? DEFAULT_OUTPUT : '.'),
        }
    }

    const pointlessInstall = PLAIN_INSTALL.test(installCommand) && !hasPackageJsonAbove(contextPath, repoRoot)
    return {
        install: installCommand && !pointlessInstall ? installCommand : null,
        build: buildCommand || null,
        // With a build command but no output directory, keep the documented default.
        output: outputDirectory || (buildCommand ? DEFAULT_OUTPUT : '.'),
    }
}

/**
 * Files to upload, relative to `outputPath`. The output can be the repository
 * itself, so git's own data (the full history of a possibly private repo) and
 * installed packages next to the site are left out.
 */
function listOutputFiles(outputPath) {
    return fs.readdirSync(outputPath, { recursive: true }).filter((file) => {
        const parts = file.split(path.sep)
        if (parts.includes('.git') || parts[0] === 'node_modules') return false
        return !fs.lstatSync(path.join(outputPath, file)).isDirectory()
    })
}

module.exports = { planStaticBuild, listOutputFiles, DEFAULT_INSTALL, DEFAULT_BUILD }
