use anyhow::{anyhow, Result};
use moka::future::Cache;
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// The Redis route cache uses the complete incoming hostname.
pub fn cache_key(hostname: &str) -> String {
    format!("route:{hostname}")
}

#[derive(Debug, PartialEq, Eq)]
pub enum RouteLookup<'a> {
    ProjectSlug(&'a str),
    CustomDomain(&'a str),
}

/// Mirror deployment-lookup.js's hostname split. The database query for a
/// project slug and the verified custom-domain query remain separate.
pub fn lookup_for_host<'a>(hostname: &'a str, base_domain: &str) -> RouteLookup<'a> {
    if hostname == base_domain || hostname.ends_with(&format!(".{base_domain}")) {
        RouteLookup::ProjectSlug(hostname.split('.').next().unwrap_or(""))
    } else {
        RouteLookup::CustomDomain(hostname)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    #[sqlx(rename = "projectId")]
    pub project_id: String,
    #[sqlx(rename = "deploymentId")]
    pub deployment_id: String,
    pub slug: String,
    #[sqlx(rename = "type")]
    #[serde(rename = "type")]
    pub deployment_type: String,
    #[sqlx(rename = "outputPrefix")]
    pub output_prefix: Option<String>,
    #[sqlx(rename = "appUrl")]
    pub app_url: Option<String>,
}

pub struct Router {
    l1: Cache<String, Option<Route>>,
    database: PgPool,
    redis_client: redis::Client,
    redis_connection: Mutex<RedisConnection>,
    base_domain: String,
    /// Bumped by every `route-invalidate` message. A lookup that was already
    /// running when one arrived may have read the old route, so its result
    /// answers its waiters but is not kept in L1 or written to Redis.
    invalidations: AtomicU64,
}

#[derive(Default)]
struct RedisConnection {
    connection: Option<redis::aio::ConnectionManager>,
    retry_after: Option<Instant>,
}

impl Router {
    pub fn new(database: PgPool, redis_client: redis::Client, base_domain: String) -> Self {
        Self {
            l1: Cache::builder()
                .time_to_live(Duration::from_secs(5))
                .max_capacity(10_000)
                .build(),
            database,
            redis_client,
            redis_connection: Mutex::new(RedisConnection::default()),
            base_domain,
            invalidations: AtomicU64::new(0),
        }
    }

    pub async fn resolve(&self, hostname: &str) -> Result<Option<Route>> {
        // DNS names are case-insensitive and browsers send lowercase; the
        // Node proxy lowercases the same way before its cache key.
        let host = hostname.to_ascii_lowercase();
        // Single-flight: moka runs one init future per key and makes every
        // concurrent caller for that hostname wait for it. The future is the
        // whole `lookup` (Redis GET, then PostgreSQL, then Redis SET), so an
        // L1 expiry under load costs one Redis read and at most one query.
        // An error is handed to every waiter and not cached, so the next
        // request retries. Node does the same in route-resolver.js.
        let started = self.invalidations.load(Ordering::Acquire);
        self.cached(host.clone(), started, self.lookup(&host, started))
            .await
    }

    async fn cached(
        &self,
        host: String,
        started: u64,
        lookup: impl Future<Output = Result<Option<Route>>>,
    ) -> Result<Option<Route>> {
        let route = self
            .l1
            .try_get_with(host.clone(), lookup)
            .await
            .map_err(|error: Arc<anyhow::Error>| anyhow!(error.to_string()))?;
        // moka has already stored the result; drop it if an invalidation
        // arrived while the lookup ran.
        if self.invalidations.load(Ordering::Acquire) != started {
            self.l1.invalidate(&host).await;
        }
        Ok(route)
    }

    /// Drops the listed (lowercase) hostnames from L1; see invalidation.rs.
    pub async fn invalidate_hosts(&self, hosts: &[String]) {
        self.invalidations.fetch_add(1, Ordering::AcqRel);
        for host in hosts {
            self.l1.invalidate(host).await;
        }
    }

    async fn connection(&self) -> Option<redis::aio::ConnectionManager> {
        let mut state = self.redis_connection.lock().await;
        if let Some(connection) = &state.connection {
            return Some(connection.clone());
        }
        if state
            .retry_after
            .is_some_and(|deadline| Instant::now() < deadline)
        {
            return None;
        }
        match tokio::time::timeout(
            Duration::from_secs(2),
            redis::aio::ConnectionManager::new(self.redis_client.clone()),
        )
        .await
        {
            Ok(Ok(connection)) => {
                state.connection = Some(connection.clone());
                state.retry_after = None;
                Some(connection)
            }
            Ok(Err(error)) => {
                tracing::warn!(%error, "route Redis connection failed; using PostgreSQL");
                state.retry_after = Some(Instant::now() + Duration::from_secs(5));
                None
            }
            Err(_) => {
                tracing::warn!("route Redis connection timed out; using PostgreSQL");
                state.retry_after = Some(Instant::now() + Duration::from_secs(5));
                None
            }
        }
    }

    async fn mark_redis_failed(&self) {
        let mut state = self.redis_connection.lock().await;
        state.connection = None;
        state.retry_after = Some(Instant::now() + Duration::from_secs(5));
    }

    async fn lookup(&self, hostname: &str, started: u64) -> Result<Option<Route>> {
        let key = cache_key(hostname);
        if let Some(mut connection) = self.connection().await {
            match tokio::time::timeout(
                Duration::from_millis(500),
                connection.get::<_, Option<String>>(&key),
            )
            .await
            {
                Ok(Ok(Some(value))) => return Ok(serde_json::from_str(&value)?),
                Ok(Ok(None)) => {}
                Ok(Err(error)) => {
                    tracing::warn!(%error, "route cache read failed; using PostgreSQL");
                    self.mark_redis_failed().await;
                }
                Err(_) => {
                    tracing::warn!("route cache read timed out; using PostgreSQL");
                    self.mark_redis_failed().await;
                }
            }
        }

        let query = match self.query(hostname).await {
            // The pool no longer pings a connection before use (see db.rs),
            // so a pooled connection the server has since closed shows up
            // here as an I/O error. sqlx drops that connection; retry once.
            Err(sqlx::Error::Io(error)) => {
                tracing::warn!(%error, "route query hit a closed connection; retrying once");
                self.query(hostname).await?
            }
            result => result?,
        };

        if self.invalidations.load(Ordering::Acquire) != started {
            return Ok(query);
        }
        if let Some(mut connection) = self.connection().await {
            let value = serde_json::to_string(&query)?;
            let write = tokio::time::timeout(
                Duration::from_millis(500),
                connection.set_ex::<_, _, ()>(&key, value, 30),
            )
            .await;
            if !matches!(write, Ok(Ok(()))) {
                tracing::warn!("route cache write failed or timed out");
                self.mark_redis_failed().await;
            }
        }
        Ok(query)
    }

    /// One PostgreSQL round trip per lookup once the statement is prepared:
    /// `query_as` with binds uses sqlx's per-connection statement cache.
    async fn query(&self, hostname: &str) -> sqlx::Result<Option<Route>> {
        match lookup_for_host(hostname, &self.base_domain) {
            RouteLookup::ProjectSlug(slug) => {
                sqlx::query_as::<_, Route>(
                    r#"SELECT p.id::text AS "projectId", d.id::text AS "deploymentId", p.slug,
                          d.type::text AS "type", d."outputPrefix", d."appUrl"
                   FROM "Project" p JOIN "Deployment" d ON d.id = p."activeDeploymentId"
                   WHERE p.slug = $1 AND p."deletedAt" IS NULL"#,
                )
                .bind(slug)
                .fetch_optional(&self.database)
                .await
            }
            RouteLookup::CustomDomain(domain) => {
                sqlx::query_as::<_, Route>(
                    r#"SELECT p.id::text AS "projectId", d.id::text AS "deploymentId", p.slug,
                          d.type::text AS "type", d."outputPrefix", d."appUrl"
                   FROM "CustomDomain" cd JOIN "Project" p ON p.id = cd."projectId"
                   JOIN "Deployment" d ON d.id = p."activeDeploymentId"
                   WHERE cd.domain = $1 AND cd.verified = true AND p."deletedAt" IS NULL"#,
                )
                .bind(domain)
                .fetch_optional(&self.database)
                .await
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::postgres::PgPoolOptions;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A "database" that accepts TCP connections and never answers, so every
    /// lookup that reaches PostgreSQL hangs until the acquire timeout. Counts
    /// accepted connections: one per lookup that got past L1 and Redis.
    async fn silent_database() -> (u16, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let accepted = Arc::new(AtomicUsize::new(0));
        let counter = accepted.clone();
        let task = tokio::spawn(async move {
            let mut open = Vec::new();
            while let Ok((socket, _)) = listener.accept().await {
                counter.fetch_add(1, Ordering::SeqCst);
                open.push(socket);
            }
        });
        (port, accepted, task)
    }

    #[tokio::test]
    async fn concurrent_misses_share_one_redis_and_postgres_lookup() {
        let (port, accepted, server) = silent_database().await;
        let database = PgPoolOptions::new()
            .max_connections(10)
            .acquire_timeout(Duration::from_millis(300))
            .connect_lazy(&format!(
                "postgres://u:p@127.0.0.1:{port}/db?sslmode=disable"
            ))
            .unwrap();
        // Redis is unreachable, so each lookup goes on to PostgreSQL.
        let redis = redis::Client::open("redis://127.0.0.1:1/").unwrap();
        let router = Arc::new(Router::new(database, redis, "example.test".into()));

        let lookups = (0..20).map(|i| {
            let router = router.clone();
            // Mixed case shares the lowercase key.
            let host = if i % 2 == 0 {
                "app.example.test"
            } else {
                "App.Example.Test"
            };
            tokio::spawn(async move { router.resolve(host).await })
        });
        let results = futures_util::future::join_all(lookups).await;
        assert!(results
            .iter()
            .all(|result| result.as_ref().unwrap().is_err()));
        assert_eq!(accepted.load(Ordering::SeqCst), 1);

        // The failure was not cached: the next request looks up again.
        assert!(router.resolve("app.example.test").await.is_err());
        assert_eq!(accepted.load(Ordering::SeqCst), 2);
        server.abort();
    }

    #[tokio::test]
    async fn failed_redis_connection_enters_a_short_cooldown() {
        let database = PgPoolOptions::new()
            .connect_lazy("postgres://unused:unused@127.0.0.1/unused")
            .unwrap();
        let redis = redis::Client::open("redis://127.0.0.1:1/").unwrap();
        let router = Router::new(database, redis, "example.test".into());
        assert!(router.connection().await.is_none());
        let started = Instant::now();
        assert!(router.connection().await.is_none());
        assert!(started.elapsed() < Duration::from_millis(100));
    }

    fn lazy_router() -> Router {
        let database = PgPoolOptions::new()
            .connect_lazy("postgres://unused:unused@127.0.0.1/unused")
            .unwrap();
        let redis = redis::Client::open("redis://127.0.0.1:1/").unwrap();
        Router::new(database, redis, "example.test".into())
    }

    fn sample_route() -> Route {
        Route {
            project_id: "p1".into(),
            deployment_id: "d1".into(),
            slug: "app".into(),
            deployment_type: "STATIC".into(),
            output_prefix: Some("__outputs/app/d1/".into()),
            app_url: None,
        }
    }

    #[tokio::test]
    async fn invalidate_hosts_drops_exactly_the_listed_hosts() {
        let router = lazy_router();
        for host in ["app.example.test", "custom.test", "other.example.test"] {
            router.l1.insert(host.into(), Some(sample_route())).await;
        }
        router
            .invalidate_hosts(&["app.example.test".into(), "custom.test".into()])
            .await;
        assert!(router.l1.get("app.example.test").await.is_none());
        assert!(router.l1.get("custom.test").await.is_none());
        assert!(router.l1.get("other.example.test").await.is_some());
    }

    #[tokio::test]
    async fn a_lookup_running_during_an_invalidation_is_not_kept_in_l1() {
        let router = lazy_router();
        let host = "app.example.test".to_string();
        let started = router.invalidations.load(Ordering::Acquire);
        let slow_lookup = async {
            tokio::time::sleep(Duration::from_millis(30)).await;
            Ok(Some(sample_route()))
        };
        let invalidate = async {
            tokio::time::sleep(Duration::from_millis(5)).await;
            router.invalidate_hosts(std::slice::from_ref(&host)).await;
        };
        let (route, ()) = tokio::join!(
            router.cached(host.clone(), started, slow_lookup),
            invalidate
        );
        assert_eq!(route.unwrap().unwrap().deployment_id, "d1");
        assert!(router.l1.get(&host).await.is_none());

        // Without an invalidation the result stays in L1.
        let started = router.invalidations.load(Ordering::Acquire);
        router
            .cached(host.clone(), started, async { Ok(Some(sample_route())) })
            .await
            .unwrap();
        assert!(router.l1.get(&host).await.is_some());
    }
}
