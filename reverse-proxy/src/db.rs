//! PostgreSQL pool settings, shared by name and default with the Node proxy
//! (db-pool.js).
//!
//! Opening a Postgres connection costs several round trips (TCP, SCRAM,
//! plus TLS if DATABASE_URL asks for it), which matters most when the
//! database is not on the same box. The previous pool was created
//! with `connect_lazy` and sqlx defaults, so it held no connection until
//! the first cache miss, and `test_before_acquire` added a ping round trip
//! before every lookup.

use anyhow::Result;
use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions};
use std::str::FromStr;
use std::time::Duration;

/// URL parameters libpq accepts that sqlx does not. They are removed before
/// parsing so sqlx does not warn about them on every parse, and reported once
/// at startup instead.
const UNSUPPORTED_URL_PARAMS: &[&str] = &["channel_binding"];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PoolSettings {
    /// `DB_POOL_MAX`, default 10 (pg.Pool's default).
    pub max: u32,
    /// `DB_POOL_MIN`, default 2: opened at startup and kept open.
    pub min: u32,
    /// `DB_POOL_IDLE_TIMEOUT_MS`, default 300000. `None` (0) = never.
    pub idle_timeout: Option<Duration>,
    /// `DB_POOL_ACQUIRE_TIMEOUT_MS`, default 10000. 0 falls back to default.
    pub acquire_timeout: Duration,
    /// `DB_POOL_MAX_LIFETIME_MS`, default 1800000. `None` (0) = never.
    pub max_lifetime: Option<Duration>,
}

impl Default for PoolSettings {
    fn default() -> Self {
        Self {
            max: 10,
            min: 2,
            idle_timeout: Some(Duration::from_millis(300_000)),
            acquire_timeout: Duration::from_millis(10_000),
            max_lifetime: Some(Duration::from_millis(1_800_000)),
        }
    }
}

fn millis(value: u64) -> Option<Duration> {
    (value > 0).then(|| Duration::from_millis(value))
}

impl PoolSettings {
    pub fn from_env() -> Self {
        Self::from_lookup(|name| std::env::var(name).ok())
    }

    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Self {
        let defaults = Self::default();
        let number = |name: &str| get(name).and_then(|value| value.trim().parse::<u64>().ok());
        let max = number("DB_POOL_MAX")
            .map(|value| value.clamp(1, u32::MAX as u64) as u32)
            .unwrap_or(defaults.max);
        let min = number("DB_POOL_MIN")
            .map(|value| value.min(max as u64) as u32)
            .unwrap_or(defaults.min.min(max));
        Self {
            max,
            min,
            idle_timeout: number("DB_POOL_IDLE_TIMEOUT_MS")
                .map(millis)
                .unwrap_or(defaults.idle_timeout),
            acquire_timeout: number("DB_POOL_ACQUIRE_TIMEOUT_MS")
                .and_then(millis)
                .unwrap_or(defaults.acquire_timeout),
            max_lifetime: number("DB_POOL_MAX_LIFETIME_MS")
                .map(millis)
                .unwrap_or(defaults.max_lifetime),
        }
    }

    pub fn pool_options(&self) -> PgPoolOptions {
        PgPoolOptions::new()
            .max_connections(self.max)
            .min_connections(self.min)
            .acquire_timeout(self.acquire_timeout)
            .idle_timeout(self.idle_timeout)
            .max_lifetime(self.max_lifetime)
            // The default pings every connection before handing it out: one
            // extra round trip to the database on every route lookup, about
            // as long as the lookup itself. pg.Pool in the Node proxy does not
            // ping either. A connection the server has closed instead fails
            // the query with an I/O error, and routing.rs retries such a
            // lookup once on a fresh connection.
            .test_before_acquire(false)
    }
}

/// Parses `DATABASE_URL`, dropping parameters sqlx does not support. Returns
/// the names that were dropped so the caller can log them once.
///
/// `channel_binding=require` is one of them: sqlx's SCRAM authentication
/// does not do channel binding, so it is not enforced. TLS itself is still
/// governed by `sslmode`. The statement cache stays at sqlx's default (100
/// per connection), so each lookup query is prepared once per connection.
pub fn connect_options(database_url: &str) -> Result<(PgConnectOptions, Vec<String>)> {
    let mut url = url::Url::parse(database_url)?;
    let mut dropped = Vec::new();
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(key, _)| {
            let unsupported = UNSUPPORTED_URL_PARAMS.contains(&key.as_ref());
            if unsupported {
                dropped.push(key.to_string());
            }
            !unsupported
        })
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    if !dropped.is_empty() {
        if kept.is_empty() {
            url.set_query(None);
        } else {
            url.query_pairs_mut().clear().extend_pairs(kept);
        }
    }
    Ok((PgConnectOptions::from_str(url.as_str())?, dropped))
}

/// Opens `min` connections at once so the first route lookup does not pay
/// for connection setup. sqlx's own maintenance only tops the pool up to
/// `min_connections` after its first period (the idle timeout). Never fails:
/// a database that is briefly unreachable must not stop the proxy from
/// starting or serving cached routes.
pub async fn warm(pool: PgPool, min: u32) -> u32 {
    let attempts = (0..min).map(|_| pool.acquire());
    let results = futures_util::future::join_all(attempts).await;
    let opened = results.iter().filter(|result| result.is_ok()).count() as u32;
    if let Some(Err(error)) = results.iter().find(|result| result.is_err()) {
        tracing::warn!(%error, opened, min, "PostgreSQL pool warm-up incomplete");
    }
    opened
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn from(pairs: &[(&str, &str)]) -> PoolSettings {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        PoolSettings::from_lookup(|name| map.get(name).cloned())
    }

    #[test]
    fn defaults_match_the_node_pool() {
        let settings = from(&[]);
        assert_eq!(settings, PoolSettings::default());
        let options = settings.pool_options();
        assert_eq!(options.get_max_connections(), 10);
        assert_eq!(options.get_min_connections(), 2);
        assert_eq!(options.get_acquire_timeout(), Duration::from_secs(10));
        assert_eq!(options.get_idle_timeout(), Some(Duration::from_secs(300)));
        assert_eq!(options.get_max_lifetime(), Some(Duration::from_secs(1800)));
        assert!(!options.get_test_before_acquire());
    }

    #[test]
    fn env_overrides_are_applied_and_bad_values_ignored() {
        let settings = from(&[
            ("DB_POOL_MAX", "4"),
            ("DB_POOL_MIN", "9"),
            ("DB_POOL_IDLE_TIMEOUT_MS", "0"),
            ("DB_POOL_ACQUIRE_TIMEOUT_MS", "soon"),
            ("DB_POOL_MAX_LIFETIME_MS", "60000"),
        ]);
        assert_eq!(
            settings,
            PoolSettings {
                max: 4,
                min: 4,
                idle_timeout: None,
                acquire_timeout: Duration::from_secs(10),
                max_lifetime: Some(Duration::from_secs(60)),
            }
        );
        assert_eq!(from(&[("DB_POOL_MIN", "0")]).min, 0);
        assert_eq!(
            from(&[("DB_POOL_ACQUIRE_TIMEOUT_MS", "0")]).acquire_timeout,
            Duration::from_secs(10)
        );
    }

    #[test]
    fn channel_binding_is_dropped_and_reported() {
        let (options, dropped) = connect_options(
            "postgresql://user:pw@db.example.test/app?sslmode=require&channel_binding=require",
        )
        .unwrap();
        assert_eq!(dropped, vec!["channel_binding".to_string()]);
        assert_eq!(options.get_host(), "db.example.test");
        assert_eq!(options.get_database(), Some("app"));
        assert!(matches!(
            options.get_ssl_mode(),
            sqlx::postgres::PgSslMode::Require
        ));

        let (_, dropped) =
            connect_options("postgresql://user:pw@db.example.test/app?channel_binding=require")
                .unwrap();
        assert_eq!(dropped, vec!["channel_binding".to_string()]);
        let (_, dropped) = connect_options("postgres://user:pw@db.example.test/app").unwrap();
        assert!(dropped.is_empty());
    }

    #[tokio::test]
    async fn warm_up_never_fails_when_the_database_is_down() {
        let (options, _) = connect_options("postgres://u:p@127.0.0.1:1/db").unwrap();
        let pool = PoolSettings {
            acquire_timeout: Duration::from_millis(300),
            ..PoolSettings::default()
        }
        .pool_options()
        .connect_lazy_with(options);
        assert_eq!(warm(pool, 2).await, 0);
    }
}
