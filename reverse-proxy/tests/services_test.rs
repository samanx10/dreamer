use dreamer_reverse_proxy::metrics::{Metrics, Sample};
use dreamer_reverse_proxy::routing::Router;
use redis::AsyncCommands;
use sqlx::postgres::PgPoolOptions;
use std::time::{SystemTime, UNIX_EPOCH};

fn sample(client_ip: &str, status: u16, elapsed_ms: u64, bytes: u64) -> Sample<'_> {
    Sample {
        client_ip,
        status,
        elapsed_ms,
        latency_ms: elapsed_ms,
        bytes,
        url: "/orders/42?token=secret",
    }
}

#[tokio::test]
async fn rediss_connects_with_a_trusted_ca() {
    let (Ok(url), Ok(cert_path)) = (
        std::env::var("TEST_REDIS_TLS_URL"),
        std::env::var("TEST_REDIS_CA_CERT"),
    ) else {
        return;
    };
    let client = redis::Client::build_with_tls(
        url,
        redis::TlsCertificates {
            client_tls: None,
            root_cert: Some(std::fs::read(cert_path).unwrap()),
        },
    )
    .unwrap();
    let mut connection = client.get_multiplexed_async_connection().await.unwrap();
    let pong: String = redis::cmd("PING")
        .query_async(&mut connection)
        .await
        .unwrap();
    assert_eq!(pong, "PONG");
}

#[tokio::test]
async fn route_cache_and_metrics_match_the_existing_services() {
    let (Ok(database_url), Ok(redis_url)) = (
        std::env::var("TEST_DATABASE_URL"),
        std::env::var("TEST_REDIS_URL"),
    ) else {
        return;
    };
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_micros();
    let schema = format!("rust_proxy_test_{unique}");
    let slug = format!("testslug{unique}");
    let custom = format!("test{unique}.example");
    let unverified = format!("unverified{unique}.example");
    let default_host = format!("{slug}.singularitydev.xyz");
    let database = PgPoolOptions::new()
        .max_connections(1)
        .connect(&database_url)
        .await
        .unwrap();
    sqlx::query(&format!("CREATE SCHEMA {schema}"))
        .execute(&database)
        .await
        .unwrap();
    sqlx::query(&format!("SET search_path TO {schema}"))
        .execute(&database)
        .await
        .unwrap();
    for statement in [
        r#"CREATE TABLE "Deployment" (id uuid PRIMARY KEY, type text NOT NULL, "outputPrefix" text, "appUrl" text)"#,
        r#"CREATE TABLE "Project" (id uuid PRIMARY KEY, slug text NOT NULL, "activeDeploymentId" uuid REFERENCES "Deployment"(id), "deletedAt" timestamptz)"#,
        r#"CREATE TABLE "CustomDomain" (domain text PRIMARY KEY, "projectId" uuid REFERENCES "Project"(id), verified boolean NOT NULL)"#,
    ] {
        sqlx::query(statement).execute(&database).await.unwrap();
    }
    sqlx::query(r#"INSERT INTO "Deployment" VALUES ('22222222-2222-2222-2222-222222222222','STATIC','__outputs/slug',NULL)"#)
        .execute(&database).await.unwrap();
    sqlx::query(r#"INSERT INTO "Project" VALUES ('11111111-1111-1111-1111-111111111111',$1,'22222222-2222-2222-2222-222222222222',NULL)"#)
        .bind(&slug).execute(&database).await.unwrap();
    for (domain, verified) in [(&custom, true), (&unverified, false)] {
        sqlx::query(
            r#"INSERT INTO "CustomDomain" VALUES ($1,'11111111-1111-1111-1111-111111111111',$2)"#,
        )
        .bind(domain)
        .bind(verified)
        .execute(&database)
        .await
        .unwrap();
    }

    let redis = redis::Client::open(redis_url).unwrap();
    let cleanup = database.clone();
    let router = Router::new(database, redis.clone(), "singularitydev.xyz".into());
    assert_eq!(
        router.resolve(&default_host).await.unwrap().unwrap().slug,
        slug
    );
    assert_eq!(router.resolve(&custom).await.unwrap().unwrap().slug, slug);
    assert!(router.resolve(&unverified).await.unwrap().is_none());
    let mut inspector = redis.get_multiplexed_async_connection().await.unwrap();
    let cached: String = inspector
        .get(format!("route:{default_host}"))
        .await
        .unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&cached).unwrap()["type"],
        "STATIC"
    );
    let negative: String = inspector.get(format!("route:{unverified}")).await.unwrap();
    assert_eq!(negative, "null");

    let metrics = Metrics::new(redis.clone());
    let project_id = format!("test-project-{unique}");
    metrics.record(&project_id, sample("203.0.113.10", 200, 100, 12));
    metrics.record(&project_id, sample("203.0.113.10", 502, 10, 0));
    metrics.flush().await.unwrap();
    let members: Vec<String> = inspector
        .smembers("metrics:active-intervals")
        .await
        .unwrap();
    let member = members
        .iter()
        .find(|member| member.starts_with(&project_id))
        .unwrap();
    let base = format!("metrics:{member}");
    let requests: i64 = inspector.get(format!("{base}:requests")).await.unwrap();
    let maximum: i64 = inspector.get(format!("{base}:rt_max")).await.unwrap();
    let visitors: i64 = redis::cmd("PFCOUNT")
        .arg(format!("{base}:visitors"))
        .query_async(&mut inspector)
        .await
        .unwrap();
    assert_eq!((requests, maximum, visitors), (2, 100, 1));
    let deltas: Vec<String> = inspector
        .lrange(format!("{base}:deltas"), 0, -1)
        .await
        .unwrap();
    assert_eq!(
        deltas,
        [r#"{"lat":[[6,1],[13,1]],"other":[0,0,0],"paths":[["/orders/:id",2,0,1]],"v":1}"#]
    );
    let ttl: i64 = inspector.ttl(format!("{base}:deltas")).await.unwrap();
    assert!(ttl > 0 && ttl <= 3600);
    let _: Option<String> = redis::cmd("GETDEL")
        .arg(format!("{base}:requests"))
        .query_async(&mut inspector)
        .await
        .unwrap();
    metrics.record(&project_id, sample("203.0.113.11", 200, 20, 5));
    metrics.flush().await.unwrap();
    let ttl: i64 = inspector.ttl(format!("{base}:requests")).await.unwrap();
    assert!(ttl > 0 && ttl <= 3600);
    let maximum: i64 = inspector.get(format!("{base}:rt_max")).await.unwrap();
    assert_eq!(maximum, 100);
    sqlx::query(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&cleanup)
        .await
        .unwrap();
}
