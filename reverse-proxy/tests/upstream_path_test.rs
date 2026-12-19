use dreamer_reverse_proxy::upstream_path::{dynamic_path, static_path, static_rel};

#[test]
fn static_paths_use_the_project_slug_and_keep_queries() {
    assert_eq!(
        static_path("GET", "/dashboard?utm=x", "/__outputs", "slug"),
        "/__outputs/slug/index.html?utm=x"
    );
    assert_eq!(
        static_path("GET", "/assets/app.js?v=2", "/__outputs/", "slug"),
        "/__outputs/slug/assets/app.js?v=2"
    );
}

#[test]
fn dynamic_paths_are_unchanged() {
    assert_eq!(dynamic_path("/dashboard?utm=x"), "/dashboard?utm=x");
}

const DEPLOYMENT: &str = "6f1c2b1e-9a3d-4c55-8e21-0b7f4d2a9c10";

#[test]
fn a_per_deployment_prefix_serves_that_deployment_folder() {
    let prefix = format!("__outputs/demo-app/{DEPLOYMENT}/");
    let rel = static_rel("demo-app", Some(&prefix));
    assert_eq!(rel, format!("demo-app/{DEPLOYMENT}"));
    assert_eq!(
        static_path("GET", "/dashboard?utm=x", "/__outputs", rel),
        format!("/__outputs/demo-app/{DEPLOYMENT}/index.html?utm=x")
    );
    let without_slash = format!("__outputs/demo-app/{DEPLOYMENT}");
    assert_eq!(
        static_rel("demo-app", Some(&without_slash)),
        format!("demo-app/{DEPLOYMENT}")
    );
}

#[test]
fn a_legacy_or_missing_prefix_uses_the_slug() {
    assert_eq!(
        static_rel("demo-app", Some("__outputs/demo-app/")),
        "demo-app"
    );
    assert_eq!(static_rel("demo-app", None), "demo-app");
    assert_eq!(static_rel("demo-app", Some("")), "demo-app");
    assert_eq!(
        static_path(
            "GET",
            "/assets/app.js",
            "/__outputs",
            static_rel("demo-app", None)
        ),
        "/__outputs/demo-app/assets/app.js"
    );
}

#[test]
fn a_prefix_outside_this_project_falls_back_to_the_slug() {
    for prefix in [
        format!("__outputs/other-app/{DEPLOYMENT}/"),
        format!("__outputs/demo-app-2/{DEPLOYMENT}/"),
        "__outputs/demo-app".to_string(),
        format!("demo-app/{DEPLOYMENT}/"),
        "__outputs/demo-app/../other-app/".to_string(),
        "__outputs/demo-app/./x/".to_string(),
        "__outputs/demo-app//x/".to_string(),
        "__outputs/demo-app/x?y/".to_string(),
        "__outputs/demo-app/x%2F/".to_string(),
    ] {
        assert_eq!(
            static_rel("demo-app", Some(&prefix)),
            "demo-app",
            "{prefix}"
        );
    }
}
