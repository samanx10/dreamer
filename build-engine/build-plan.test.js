const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { planStaticBuild, listOutputFiles } = require('./build-plan')

const WITH_BUILD = JSON.stringify({ scripts: { build: 'vite build' } })

function repo(files, packageJson = WITH_BUILD) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-'))
    for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), file.endsWith('package.json') ? packageJson : '{}')
    }
    return root
}
const plan = (root, settings = {}, dir = '') =>
    planStaticBuild({ installCommand: '', buildCommand: '', outputDirectory: '', ...settings, contextPath: path.join(root, dir), repoRoot: root })

test('no package.json and nothing configured: served as it is', () => {
    assert.deepEqual(plan(repo(['index.html'])), { install: null, build: null, output: '.' })
})

test('with a package.json the defaults are unchanged', () => {
    assert.deepEqual(plan(repo(['package.json'])), { install: 'npm ci --legacy-peer-deps', build: 'npm run build', output: 'dist' })
})

test('a package.json without a build script: installed, then served as it is', () => {
    const root = repo(['package.json', 'index.html'], '{"dependencies":{}}')
    assert.deepEqual(plan(root), { install: 'npm ci --legacy-peer-deps', build: null, output: '.' })
    assert.equal(plan(root, { outputDirectory: 'public' }).output, 'public')
    assert.equal(plan(root, { buildCommand: 'make site' }).build, 'make site')
})

test('an unreadable package.json still runs the build, so npm reports it', () => {
    assert.equal(plan(repo(['package.json'], '{ nope')).build, 'npm run build')
})

test('configured commands and output always win when there is a package.json', () => {
    const settings = { installCommand: 'pnpm install', buildCommand: 'pnpm build', outputDirectory: 'out' }
    assert.deepEqual(plan(repo(['package.json']), settings), { install: 'pnpm install', build: 'pnpm build', output: 'out' })
})

test('without a package.json, configured commands still run', () => {
    const root = repo(['config.toml'])
    assert.deepEqual(plan(root, { installCommand: './setup.sh', buildCommand: 'hugo', outputDirectory: 'public' }), { install: './setup.sh', build: 'hugo', output: 'public' })
    assert.deepEqual(plan(root, { buildCommand: 'make site' }), { install: null, build: 'make site', output: 'dist' })
    assert.equal(plan(root, { installCommand: 'npm install -g hugo-bin' }).install, 'npm install -g hugo-bin')
    assert.equal(plan(root, { installCommand: 'npm install && ./x' }).install, 'npm install && ./x')
})

test('a plain install stored by the detector is skipped when the repository has no package.json', () => {
    const root = repo(['index.html'])
    for (const installCommand of ['npm install', 'npm ci --legacy-peer-deps', 'yarn', 'yarn install --frozen-lockfile', 'pnpm install --frozen-lockfile', 'bun install']) {
        assert.equal(plan(root, { installCommand, outputDirectory: '.' }).install, null, installCommand)
    }
})

test('root directory: its own package.json decides, and a configured install may use the repository root', () => {
    const root = repo(['package.json', 'docs/index.html', 'apps/web/package.json'])
    assert.deepEqual(plan(root, {}, 'docs'), { install: null, build: null, output: '.' })
    assert.equal(plan(root, { installCommand: 'npm ci' }, 'docs').install, 'npm ci')
    assert.equal(plan(root, {}, 'apps/web').build, 'npm run build')
})

test('never looks above the clone', () => {
    const outer = repo(['package.json', 'clone/index.html'])
    const root = path.join(outer, 'clone')
    assert.equal(plan(root, { installCommand: 'npm install' }).install, null)
})

test('uploads the site but not .git or node_modules', () => {
    const root = repo(['index.html', 'css/site.css', '.well-known/security.txt', '.git/config', 'vendor/.git/HEAD', 'node_modules/a/index.js', 'assets/node_modules/b.js'])
    assert.deepEqual(listOutputFiles(root).sort(), ['.well-known/security.txt', 'assets/node_modules/b.js', 'css/site.css', 'index.html'])
})
