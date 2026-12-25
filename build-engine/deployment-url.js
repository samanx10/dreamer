/** Where a deployed project opens. Server installs have TLS on 443; a laptop serves http on the proxy's own port. */
function deploymentUrl(projectSlug, env = process.env) {
    const scheme = env.APP_URL_SCHEME === 'http' ? 'http' : 'https'
    const port = env.APP_URL_PORT ? `:${env.APP_URL_PORT}` : ''
    return `${scheme}://${projectSlug}.${env.BASE_DOMAIN}${port}`
}

module.exports = { deploymentUrl }
