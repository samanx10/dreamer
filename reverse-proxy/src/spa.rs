/// Preserve the Node proxy's proactive SPA rewrite. A missing asset with an
/// extension continues upstream unchanged, even if it eventually returns 404.
pub fn rewrite_static_url(method: &str, url: &str) -> String {
    if method != "GET" && method != "HEAD" {
        return url.to_owned();
    }

    let (pathname, query) = match url.split_once('?') {
        Some((path, query)) => (path, format!("?{query}")),
        None => (url, String::new()),
    };

    // decodeURIComponent in the Node implementation either decodes the
    // complete path or leaves the complete raw path unchanged on any error.
    let decoded = decode_uri_component(pathname);
    let last_segment = decoded.rsplit('/').next().unwrap_or("");
    if last_segment.contains('.') {
        url.to_owned()
    } else {
        format!("/index.html{query}")
    }
}

fn decode_uri_component(path: &str) -> String {
    let input = path.as_bytes();
    let mut decoded = Vec::with_capacity(input.len());
    let mut index = 0;
    while index < input.len() {
        if input[index] == b'%' {
            if index + 2 >= input.len() {
                return path.to_owned();
            }
            match (hex(input[index + 1]), hex(input[index + 2])) {
                (Some(high), Some(low)) => decoded.push((high << 4) | low),
                _ => return path.to_owned(),
            }
            index += 3;
        } else {
            decoded.push(input[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).unwrap_or_else(|_| path.to_owned())
}

fn hex(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
