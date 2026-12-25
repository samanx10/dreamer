//! What a request contributes to the metrics beyond plain counters: which
//! latency bucket it falls in and which (normalised) path it counts under.
//!
//! `request-metrics.js` is the Node twin and explains the rules. Both are
//! tested against `tests/metric-vectors.json`; change the three together.

pub const LATENCY_BOUNDS_MS: [u64; 30] = [
    1, 2, 3, 4, 5, 7, 10, 14, 20, 28, 40, 56, 80, 110, 150, 200, 280, 400, 560, 800, 1100, 1500,
    2000, 2800, 4000, 5600, 8000, 11000, 15000, 30000,
];
/// One more than the bounds: everything slower than the last one.
pub const LATENCY_BUCKETS: usize = LATENCY_BOUNDS_MS.len() + 1;

pub fn latency_bucket(ms: u64) -> usize {
    LATENCY_BOUNDS_MS.partition_point(|bound| *bound < ms)
}

const ID: &str = ":id";
const MAX_RAW_LENGTH: usize = 2048;
const MAX_SEGMENTS: usize = 6;
const MAX_SEGMENT_LENGTH: usize = 80;
const MAX_PATH_LENGTH: usize = 120;

const ASSET_EXTENSIONS: [&str; 27] = [
    "js", "mjs", "css", "map", "wasm", "png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico",
    "bmp", "woff", "woff2", "ttf", "otf", "eot", "mp3", "mp4", "webm", "ogg", "wav", "pdf", "zip",
    "gz",
];

const SECRET_PARENTS: [&str; 18] = [
    "token",
    "tokens",
    "reset",
    "reset-password",
    "password",
    "verify",
    "verify-email",
    "confirm",
    "activate",
    "invite",
    "invites",
    "invitation",
    "magic",
    "magic-link",
    "share",
    "secret",
    "key",
    "unsubscribe",
];

/// True for a segment that names one record (or could be a secret) rather than a page.
fn is_identifier(segment: &[u8]) -> bool {
    if segment.len() > MAX_SEGMENT_LENGTH {
        return true;
    }
    let mut letters = 0;
    for token in segment.split(|byte| matches!(byte, b'-' | b'_' | b'.' | b'~')) {
        let mut digits = 0;
        let mut switches = 0;
        let mut previous: Option<bool> = None;
        for byte in token {
            let digit = byte.is_ascii_digit();
            if !digit && !byte.is_ascii_alphabetic() {
                return true;
            }
            if previous.is_some_and(|kind| kind != digit) {
                switches += 1;
            }
            previous = Some(digit);
            if digit {
                digits += 1;
            } else {
                letters += 1;
            }
        }
        let mixed = digits > 0 && digits < token.len();
        if token.len() > 20
            || (digits >= 6 && !mixed)
            || (mixed && (token.len() >= 12 || (token.len() >= 8 && switches >= 2)))
        {
            return true;
        }
    }
    letters == 0
}

fn asset_extension(segment: &[u8]) -> Option<&'static str> {
    let dot = segment.iter().rposition(|byte| *byte == b'.')?;
    let extension = &segment[dot + 1..];
    ASSET_EXTENSIONS
        .iter()
        .find(|known| known.as_bytes().eq_ignore_ascii_case(extension))
        .copied()
}

/// `/blog/8431/edit?draft=1` -> `/blog/:id/edit`.
pub fn normalize_path(url: &str) -> String {
    let mut raw = url.as_bytes();
    if raw.first() != Some(&b'/') {
        // Absolute-form request target ("GET http://host/path").
        let start = url
            .find("://")
            .and_then(|scheme| url[scheme + 3..].find('/').map(|at| scheme + 3 + at));
        match start {
            Some(start) => raw = &raw[start..],
            None => return "/".into(),
        }
    }
    raw = &raw[..raw.len().min(MAX_RAW_LENGTH)];
    if let Some(query) = raw.iter().position(|byte| matches!(byte, b'?' | b'#')) {
        raw = &raw[..query];
    }

    let mut path = String::with_capacity(raw.len().min(MAX_PATH_LENGTH + 2));
    let mut count = 0;
    let mut parent: &[u8] = b"";
    let mut segments = raw
        .split(|byte| *byte == b'/')
        .filter(|segment| !segment.is_empty())
        .peekable();
    while let Some(segment) = segments.next() {
        let extension = match segments.peek() {
            None => asset_extension(segment),
            Some(_) => None,
        };
        let secret = SECRET_PARENTS
            .iter()
            .any(|known| known.as_bytes().eq_ignore_ascii_case(parent));
        let asset;
        let name = if let Some(extension) = extension {
            asset = format!("*.{extension}");
            asset.as_str()
        } else if secret || is_identifier(segment) {
            ID
        } else {
            // is_identifier rejected everything that isn't plain ASCII.
            std::str::from_utf8(segment).unwrap_or(ID)
        };
        if count == MAX_SEGMENTS || path.len() + 1 + name.len() > MAX_PATH_LENGTH {
            path.push_str("/*");
            return path;
        }
        path.push('/');
        path.push_str(name);
        count += 1;
        parent = segment;
    }
    if path.is_empty() {
        path.push('/');
    }
    path
}
