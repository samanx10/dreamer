//! Drops L1 route cache entries as soon as the API switches a project's live
//! deployment, instead of serving the old route for up to the L1 TTL. The API
//! deletes the Redis (L2) keys first and then publishes
//! `{"hosts":["demo-app.singularitydev.xyz","polyglot.com"]}` on
//! `route-invalidate` (api-server lib/route-cache.ts,
//! docs/playbook/proxy-spec-p2.md section 2). The Node proxy does the same in
//! route-invalidation.js.

use crate::proxy::AppState;
use futures_util::StreamExt;
use std::sync::Arc;
use std::time::Duration;

pub const ROUTE_INVALIDATE_CHANNEL: &str = "route-invalidate";

/// The lowercase hostnames in a message, or `None` if it is malformed.
pub fn parse_invalidation(payload: &str) -> Option<Vec<String>> {
    let value: serde_json::Value = serde_json::from_str(payload).ok()?;
    let hosts: Vec<String> = value
        .as_object()?
        .get("hosts")?
        .as_array()?
        .iter()
        .filter_map(|host| host.as_str())
        .filter(|host| !host.is_empty())
        .map(str::to_ascii_lowercase)
        .collect();
    (!hosts.is_empty()).then_some(hosts)
}

/// Subscribes on a connection of its own (separate from the route cache
/// connection) and keeps doing so: when the subscription drops it reconnects
/// with a capped backoff. A message missed meanwhile only means stale until
/// the L1 TTL. Never returns.
pub async fn run(client: redis::Client, state: Arc<AppState>) {
    let mut backoff = Duration::from_millis(200);
    loop {
        match subscribe(&client).await {
            Ok(mut messages) => {
                backoff = Duration::from_millis(200);
                tracing::info!(channel = ROUTE_INVALIDATE_CHANNEL, "subscribed");
                while let Some(message) = messages.next().await {
                    let hosts = message
                        .get_payload::<String>()
                        .ok()
                        .and_then(|payload| parse_invalidation(&payload));
                    if let Some(hosts) = hosts {
                        state.router.invalidate_hosts(&hosts).await;
                    }
                }
                tracing::warn!("route-invalidate subscription closed; reconnecting");
            }
            Err(error) => tracing::warn!(%error, "route-invalidate subscribe failed; retrying"),
        }
        tokio::time::sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(5));
    }
}

async fn subscribe(client: &redis::Client) -> anyhow::Result<redis::aio::PubSubStream> {
    let mut pubsub =
        tokio::time::timeout(Duration::from_secs(5), client.get_async_pubsub()).await??;
    pubsub.subscribe(ROUTE_INVALIDATE_CHANNEL).await?;
    Ok(pubsub.into_on_message())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_payload_the_api_publishes() {
        assert_eq!(
            parse_invalidation(r#"{"hosts":["demo-app.singularitydev.xyz","Polyglot.com"]}"#),
            Some(vec![
                "demo-app.singularitydev.xyz".to_string(),
                "polyglot.com".to_string()
            ])
        );
    }

    #[test]
    fn malformed_messages_are_ignored() {
        for payload in [
            "",
            "not json",
            "null",
            "[]",
            r#"[["a.com"]]"#,
            "{}",
            r#"{"hosts":"a.com"}"#,
            r#"{"hosts":[]}"#,
            r#"{"hosts":[1,null,""]}"#,
        ] {
            assert_eq!(parse_invalidation(payload), None, "{payload}");
        }
    }
}
