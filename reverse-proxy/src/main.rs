use anyhow::{Context, Result};
use axum::routing::any;
use dreamer_reverse_proxy::db::{self, PoolSettings};
use dreamer_reverse_proxy::invalidation;
use dreamer_reverse_proxy::metrics::Metrics;
use dreamer_reverse_proxy::proxy::{handle, AppState};
use dreamer_reverse_proxy::routing::Router;
use dreamer_reverse_proxy::upstream::UpstreamSettings;
use std::env;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let port = env::var("PORT")
        .unwrap_or_else(|_| "9000".into())
        .parse::<u16>()?;
    let base_domain = env::var("BASE_DOMAIN").unwrap_or_else(|_| "singularitydev.xyz".into());
    let static_base = url::Url::parse(&env::var("BASE_PATH").context("BASE_PATH is required")?)?;
    let database_url = env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let redis_url = env::var("REDIS_URL").unwrap_or_else(|_| "redis://localhost:6379".into());
    let redis_client = redis::Client::open(redis_url)?;
    let pool_settings = PoolSettings::from_env();
    let (connect_options, ignored) = db::connect_options(&database_url)?;
    for key in ignored {
        tracing::warn!(
            %key,
            "DATABASE_URL parameter is not supported by sqlx and is ignored; sslmode still applies"
        );
    }
    let database = pool_settings
        .pool_options()
        .connect_lazy_with(connect_options);
    // Opens DB_POOL_MIN connections in the background; never blocks startup.
    tokio::spawn(db::warm(database.clone(), pool_settings.min));
    let metrics = Arc::new(Metrics::new(redis_client.clone()));
    let state = Arc::new(AppState {
        router: Router::new(database, redis_client.clone(), base_domain),
        metrics: metrics.clone(),
        // Built once and shared, so upstream connections are pooled.
        client: UpstreamSettings::from_env().client()?,
        static_base,
    });
    // Drops L1 route entries when the API switches a project's live
    // deployment (Redis channel `route-invalidate`).
    tokio::spawn(invalidation::run(redis_client, state.clone()));
    let app = axum::Router::new().fallback(any(handle)).with_state(state);
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    tracing::info!(port, "Rust reverse proxy listening");

    let flush_ms = env::var("METRICS_FLUSH_INTERVAL_MS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(10_000);
    let (stop_tx, mut stop_rx) = watch::channel(false);
    let worker = tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(flush_ms));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        ticker.tick().await;
        loop {
            tokio::select! {
                _ = ticker.tick() => {
                    if let Err(error) = metrics.flush().await {
                        tracing::warn!(%error, "metrics flush failed; snapshot retained");
                    }
                }
                _ = stop_rx.changed() => break,
            }
        }
        if let Err(error) = metrics.flush().await {
            tracing::warn!(%error, "final metrics flush failed");
        }
    });

    // Connect info gives the handler the TCP peer address, used for the
    // visitor count when no X-Forwarded-For is present (laptop mode).
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await?;
    let _ = stop_tx.send(true);
    worker.await?;
    Ok(())
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("SIGTERM handler");
        tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = sigterm.recv() => {} }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await.expect("interrupt handler");
}
