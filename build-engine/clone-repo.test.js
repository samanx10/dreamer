const test = require('node:test')
const assert = require('node:assert/strict')

require.cache[require.resolve('ioredis')] = { exports: class { publish() {} } }

function contextPathFor(rootDirectory) {
    process.env.ROOT_DIRECTORY = rootDirectory
    delete require.cache[require.resolve('./clone-repo')]
    return require('./clone-repo').getBuildContextPath
}

for (const dir of ['does-not-exist', '../../etc']) {
    test(`root directory "${dir}" is reported as ROOT_DIR_INVALID`, () => {
        assert.throws(contextPathFor(dir), (err) => err.errorCode === 'ROOT_DIR_INVALID' && err.step === 'build' && err.message.includes(dir))
    })
}
