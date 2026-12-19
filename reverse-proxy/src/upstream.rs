//! Upstream HTTP client settings, shared by name and default with the Node
//! proxy (upstream-agents.js). One `reqwest::Client` is built at startup and
//! shared by every request through `AppState`, so its connection pool (per
//! scheme, host and port) is reused for MinIO and for each app container.

use std::time::Duration;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UpstreamSettings {
    /// `UPSTREAM_KEEPALIVE`, default true. `false` disables pooling.
    pub keep_alive: bool,
    /// `UPSTREAM_MAX_SOCKETS`, default 256: idle connections kept per host.
    /// Node also caps concurrent sockets per host at this value; reqwest
    /// has no such cap, so Rust can open more under a burst.
    pub max_sockets: usize,
    /// `UPSTREAM_IDLE_TIMEOUT_MS`, default 15000. Kept below the idle-close
    /// of MinIO and typical app servers (reqwest's default is 90 s).
    pub idle_timeout: Duration,
}

impl Default for UpstreamSettings {
    fn default() -> Self {
        Self {
            keep_alive: true,
            max_sockets: 256,
            idle_timeout: Duration::from_millis(15_000),
        }
    }
}

impl UpstreamSettings {
    pub fn from_env() -> Self {
        Self::from_lookup(|name| std::env::var(name).ok())
    }

    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Self {
        let defaults = Self::default();
        let positive = |name: &str| {
            get(name)
                .and_then(|value| value.trim().parse::<u64>().ok())
                .filter(|value| *value > 0)
        };
        Self {
            keep_alive: get("UPSTREAM_KEEPALIVE").as_deref() != Some("false"),
            max_sockets: positive("UPSTREAM_MAX_SOCKETS")
                .map(|value| value as usize)
                .unwrap_or(defaults.max_sockets),
            idle_timeout: positive("UPSTREAM_IDLE_TIMEOUT_MS")
                .map(Duration::from_millis)
                .unwrap_or(defaults.idle_timeout),
        }
    }

    pub fn client(&self) -> reqwest::Result<reqwest::Client> {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .pool_max_idle_per_host(if self.keep_alive { self.max_sockets } else { 0 })
            .pool_idle_timeout(self.idle_timeout)
            .build()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::ConnectInfo;
    use std::collections::{HashMap, HashSet};
    use std::net::SocketAddr;
    use std::sync::{Arc, Mutex};

    fn from(pairs: &[(&str, &str)]) -> UpstreamSettings {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        UpstreamSettings::from_lookup(|name| map.get(name).cloned())
    }

    #[test]
    fn defaults_and_env_overrides_match_the_node_agent() {
        assert_eq!(from(&[]), UpstreamSettings::default());
        assert_eq!(
            from(&[
                ("UPSTREAM_KEEPALIVE", "false"),
                ("UPSTREAM_MAX_SOCKETS", "64"),
                ("UPSTREAM_IDLE_TIMEOUT_MS", "4000"),
            ]),
            UpstreamSettings {
                keep_alive: false,
                max_sockets: 64,
                idle_timeout: Duration::from_secs(4),
            }
        );
        assert_eq!(from(&[("UPSTREAM_MAX_SOCKETS", "abc")]).max_sockets, 256);
    }

    async fn connections_used(settings: UpstreamSettings) -> usize {
        let peers = Arc::new(Mutex::new(HashSet::new()));
        let seen = peers.clone();
        let app =
            axum::Router::new().fallback(move |ConnectInfo(peer): ConnectInfo<SocketAddr>| {
                let seen = seen.clone();
                async move {
                    seen.lock().unwrap().insert(peer);
                    "ok"
                }
            });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await
            .unwrap()
        });
        let client = settings.client().unwrap();
        for _ in 0..5 {
            let body = client
                .get(format!("http://{address}/"))
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap();
            assert_eq!(body, "ok");
        }
        server.abort();
        let count = peers.lock().unwrap().len();
        count
    }

    #[tokio::test]
    async fn sequential_requests_reuse_one_pooled_connection() {
        assert_eq!(connections_used(UpstreamSettings::default()).await, 1);
        let no_pool = UpstreamSettings {
            keep_alive: false,
            ..UpstreamSettings::default()
        };
        assert_eq!(connections_used(no_pool).await, 5);
    }
}
