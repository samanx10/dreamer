function rewriteStaticUrl(method, url) {
    if (method !== 'GET' && method !== 'HEAD') return url

    const queryStart = url.indexOf('?')
    const pathname = queryStart === -1 ? url : url.slice(0, queryStart)
    const query = queryStart === -1 ? '' : url.slice(queryStart)

    let decodedPathname = pathname
    try {
        decodedPathname = decodeURIComponent(pathname)
    } catch {
        // Keep malformed paths on the same fallback rule as their raw form.
    }

    const lastSegment = decodedPathname.slice(decodedPathname.lastIndexOf('/') + 1)
    return lastSegment.includes('.') ? url : `/index.html${query}`
}

module.exports = { rewriteStaticUrl }
