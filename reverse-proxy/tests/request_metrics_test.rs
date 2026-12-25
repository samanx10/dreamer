use dreamer_reverse_proxy::request_metrics::{latency_bucket, normalize_path};

/// The Node proxy runs the same vectors (request-metrics.test.js).
#[test]
fn matches_the_shared_vectors() {
    let vectors: serde_json::Value =
        serde_json::from_str(include_str!("metric-vectors.json")).unwrap();
    for pair in vectors["latency"].as_array().unwrap() {
        let ms = pair[0].as_u64().unwrap();
        assert_eq!(
            latency_bucket(ms) as u64,
            pair[1].as_u64().unwrap(),
            "{ms} ms"
        );
    }
    for pair in vectors["paths"].as_array().unwrap() {
        let url = pair[0].as_str().unwrap();
        assert_eq!(normalize_path(url), pair[1].as_str().unwrap(), "{url}");
    }
}

#[test]
fn never_panics_on_bytes_that_are_not_ascii() {
    assert_eq!(normalize_path("/caf\u{e9}/menu"), "/:id/menu");
    let cut_mid_character = format!("/{}", "\u{e9}".repeat(2_000));
    assert_eq!(normalize_path(&cut_mid_character), "/:id");
}
