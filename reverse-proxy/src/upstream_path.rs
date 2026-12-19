use crate::spa::rewrite_static_url;

const OUTPUTS_ROOT: &str = "__outputs/";

/// Where a STATIC deployment's files live under `BASE_PATH` (which already
/// ends at the `__outputs` folder). Same rules as the Node proxy's
/// static-target.js; see docs/playbook/proxy-spec-p2.md section 1.
///
/// `"__outputs/{slug}/{deploymentId}/"` gives `"{slug}/{deploymentId}"`, and
/// a row from before per-deployment outputs (`"__outputs/{slug}/"`) gives
/// `"{slug}"`, exactly the old target. A missing prefix, one for another
/// project, or one whose segments are not plain names falls back to the slug.
pub fn static_rel<'a>(slug: &'a str, output_prefix: Option<&'a str>) -> &'a str {
    let Some(rest) = output_prefix.and_then(|prefix| prefix.strip_prefix(OUTPUTS_ROOT)) else {
        return slug;
    };
    let in_project = rest
        .strip_prefix(slug)
        .is_some_and(|after| after.starts_with('/'));
    let rel = rest.trim_end_matches('/');
    if in_project && rel.split('/').all(is_safe_segment) {
        rel
    } else {
        slug
    }
}

/// A plain path segment: not empty, not starting with "." (so never "." or
/// ".."), and only characters that do not change the URL.
fn is_safe_segment(segment: &str) -> bool {
    !segment.is_empty()
        && !segment.starts_with('.')
        && segment
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

/// Build the upstream request path for a STATIC deployment. `rel` comes from
/// [`static_rel`]; it is the project's folder even when the incoming host is
/// a custom domain.
pub fn static_path(method: &str, url: &str, base_path: &str, rel: &str) -> String {
    let rewritten = rewrite_static_url(method, url);
    format!("{}/{rel}{rewritten}", base_path.trim_end_matches('/'))
}

pub fn dynamic_path(url: &str) -> &str {
    url
}
