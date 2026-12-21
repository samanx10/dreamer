// Where a STATIC deployment's files live under BASE_PATH (which already ends
// at the `__outputs` folder). Same rules in the Rust proxy's
// upstream_path::static_rel; see docs/playbook/proxy-spec-p2.md section 1.
//
// New deployments store their own folder on the row,
//   "__outputs/{slug}/{deploymentId}/" -> "{slug}/{deploymentId}"
// and rows created before per-deployment outputs store the shared one,
//   "__outputs/{slug}/"                -> "{slug}"
// which is exactly the old `${BASE_PATH}/${slug}` target.
//
// Anything else falls back to the slug: a missing prefix, one that points at
// another project's folder, or one with path segments that are not plain
// names (".", "..", empty, or characters that would change the URL).

const OUTPUTS_ROOT = '__outputs/'
// A segment may not start with "." so "." and ".." never pass.
const SAFE_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/

function staticOutputPath(slug, prefix) {
    if (typeof prefix !== 'string' || !prefix.startsWith(`${OUTPUTS_ROOT}${slug}/`)) return slug
    const rel = prefix.slice(OUTPUTS_ROOT.length).replace(/\/+$/, '')
    return rel.split('/').every((segment) => SAFE_SEGMENT.test(segment)) ? rel : slug
}

function staticTarget(basePath, slug, prefix) {
    return `${basePath}/${staticOutputPath(slug, prefix)}`
}

module.exports = { staticOutputPath, staticTarget }
