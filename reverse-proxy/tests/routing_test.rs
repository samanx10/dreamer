use dreamer_reverse_proxy::routing::{cache_key, lookup_for_host, Route, RouteLookup};

#[test]
fn route_keys_use_full_hostnames() {
    assert_eq!(
        cache_key("myapp.singularitydev.xyz"),
        "route:myapp.singularitydev.xyz"
    );
    assert_eq!(cache_key("polyglot.com"), "route:polyglot.com");
}

#[test]
fn redis_json_matches_the_node_route_shape() {
    let route = Route {
        project_id: "project".into(),
        deployment_id: "deployment".into(),
        slug: "slug".into(),
        deployment_type: "STATIC".into(),
        output_prefix: Some("__outputs/slug".into()),
        app_url: None,
    };
    let value = serde_json::to_value(&route).unwrap();
    assert_eq!(
        value,
        serde_json::json!({
            "projectId": "project", "deploymentId": "deployment", "slug": "slug",
            "type": "STATIC", "outputPrefix": "__outputs/slug", "appUrl": null
        })
    );
}

#[test]
fn default_hosts_and_custom_domains_take_their_existing_lookup_paths() {
    let base = "singularitydev.xyz";
    assert_eq!(
        lookup_for_host("myapp.singularitydev.xyz", base),
        RouteLookup::ProjectSlug("myapp")
    );
    assert_eq!(
        lookup_for_host("polyglot.com", base),
        RouteLookup::CustomDomain("polyglot.com")
    );
    assert_eq!(
        lookup_for_host("bad-suffixsingularitydev.xyz", base),
        RouteLookup::CustomDomain("bad-suffixsingularitydev.xyz")
    );
}
