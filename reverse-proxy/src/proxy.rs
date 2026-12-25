use crate::metrics::{Metrics, Sample};
use crate::routing::{Route, Router};
use crate::upstream_path::{static_path, static_rel};
use axum::body::Body;
use axum::extract::{ConnectInfo, State};
use axum::http::header::{HeaderName, CONNECTION, CONTENT_LENGTH, HOST, TRANSFER_ENCODING};
use axum::http::{HeaderMap, Method, Request, Response, StatusCode};
use futures_util::StreamExt;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Instant;
use url::Url;

pub struct AppState {
    pub router: Router,
    pub metrics: Arc<Metrics>,
    pub client: reqwest::Client,
    pub static_base: Url,
}

pub async fn handle(State(state): State<Arc<AppState>>, request: Request<Body>) -> Response<Body> {
    let hostname = request
        .headers()
        .get(HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(':').next())
        .unwrap_or("");
    if hostname.is_empty() {
        return response(StatusCode::BAD_REQUEST, "Missing Host header");
    }
    let route = match state.router.resolve(hostname).await {
        Ok(Some(route)) => route,
        Ok(None) => return response(StatusCode::NOT_FOUND, "No deployment found for this domain"),
        Err(error) => {
            tracing::error!(%error, %hostname, "routing lookup failed");
            return response(StatusCode::BAD_GATEWAY, "Routing lookup failed");
        }
    };

    let started = Instant::now();
    let project_id = route.project_id.clone();
    // Set by main.rs's into_make_service_with_connect_info; absent when the
    // handler is driven without a real socket (unit tests).
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0);
    let client_ip = client_ip(request.headers(), peer);
    // Kept as the client sent it: the static branch rewrites the path.
    let url = request.uri().to_string();
    let metrics = state.metrics.clone();
    match forward(state, request, route, started, client_ip.clone()).await {
        Ok(response) => response,
        Err(error) => {
            tracing::error!(%error, "upstream proxy failed");
            let elapsed_ms = elapsed_ms(started);
            metrics.record(
                &project_id,
                Sample {
                    client_ip: &client_ip,
                    status: 502,
                    elapsed_ms,
                    latency_ms: elapsed_ms,
                    bytes: 0,
                    url: &url,
                },
            );
            response(StatusCode::BAD_GATEWAY, "Bad gateway")
        }
    }
}

async fn forward(
    state: Arc<AppState>,
    request: Request<Body>,
    route: Route,
    started: Instant,
    client_ip: String,
) -> anyhow::Result<Response<Body>> {
    let (parts, body) = request.into_parts();
    let incoming_url = parts
        .uri
        .path_and_query()
        .map(|value| value.as_str())
        .unwrap_or("/");
    let mut target = if route.deployment_type == "DYNAMIC" {
        let url = route
            .app_url
            .as_deref()
            .ok_or_else(|| anyhow::anyhow!("dynamic deployment has no app container URL"))?;
        Url::parse(url)?
    } else {
        state.static_base.clone()
    };
    let upstream_path = if route.deployment_type == "DYNAMIC" {
        format!("{}{}", target.path().trim_end_matches('/'), incoming_url)
    } else {
        // The deployment's own folder (or the slug for legacy rows); MinIO's
        // Cache-Control comes back with the response and is passed through.
        static_path(
            parts.method.as_str(),
            incoming_url,
            target.path(),
            static_rel(&route.slug, route.output_prefix.as_deref()),
        )
    };
    let (path, query) = match upstream_path.split_once('?') {
        Some((path, query)) => (path, Some(query)),
        None => (upstream_path.as_str(), None),
    };
    target.set_path(path);
    target.set_query(query);

    let blocked = connection_tokens(&parts.headers);
    let mut upstream = state.client.request(parts.method.clone(), target);
    let has_request_body = !matches!(parts.method, Method::GET | Method::HEAD)
        || parts
            .headers
            .get(CONTENT_LENGTH)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(0)
            > 0
        || parts.headers.contains_key(TRANSFER_ENCODING);
    if has_request_body {
        upstream = upstream.body(reqwest::Body::wrap_stream(body.into_data_stream()));
    }
    for (name, value) in &parts.headers {
        if name != HOST && !is_hop_header(name) && !blocked.contains(name) {
            upstream = upstream.header(name, value);
        }
    }
    let upstream = upstream.send().await?;
    // How fast the site answers, not how fast the visitor downloads or how
    // long a stream stays open.
    let latency_ms = elapsed_ms(started);
    let status = upstream.status();
    let blocked = connection_tokens(upstream.headers());
    let mut result = Response::builder().status(status);
    for (name, value) in upstream.headers() {
        if !is_hop_header(name) && !blocked.contains(name) {
            result = result.header(name, value);
        }
    }
    let mut guard = ResponseMetricGuard {
        metrics: state.metrics.clone(),
        project_id: route.project_id,
        client_ip,
        status: status.as_u16(),
        url: parts.uri.to_string(),
        started,
        latency_ms,
        bytes: 0,
    };
    let mut stream = upstream.bytes_stream();
    let measured = async_stream::stream! {
        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => {
                    guard.bytes += bytes.len() as u64;
                    yield Ok(bytes);
                }
                Err(error) => {
                    yield Err(error);
                    break;
                }
            }
        }
        drop(guard);
    };
    Ok(result.body(Body::from_stream(measured))?)
}

fn elapsed_ms(started: Instant) -> u64 {
    (started.elapsed().as_secs_f64() * 1000.0).round() as u64
}

/// Records the request when the response is done: sent in full, failed
/// part-way, or dropped because the client left. Body bytes are counted as
/// they pass, so chunked and streamed responses are measured too.
struct ResponseMetricGuard {
    metrics: Arc<Metrics>,
    project_id: String,
    client_ip: String,
    status: u16,
    url: String,
    started: Instant,
    latency_ms: u64,
    bytes: u64,
}

impl Drop for ResponseMetricGuard {
    fn drop(&mut self) {
        self.metrics.record(
            &self.project_id,
            Sample {
                client_ip: &self.client_ip,
                status: self.status,
                elapsed_ms: elapsed_ms(self.started),
                latency_ms: self.latency_ms,
                bytes: self.bytes,
                url: &self.url,
            },
        );
    }
}

fn response(status: StatusCode, message: &'static str) -> Response<Body> {
    Response::builder()
        .status(status)
        .body(Body::from(message))
        .unwrap()
}

/// Same answer as Express's `req.ip` with `trust proxy 1` in the Node proxy:
/// the last X-Forwarded-For entry (the address the one trusted hop, nginx,
/// saw), otherwise the TCP peer. The peer fallback matters in laptop mode
/// (docker-compose.local.yml), where no nginx sits in front and every
/// visitor would otherwise count as the same "unknown" one.
fn client_ip(headers: &HeaderMap, peer: Option<SocketAddr>) -> String {
    headers
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.rsplit(',').next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .or_else(|| peer.map(|address| address.ip().to_string()))
        .unwrap_or_else(|| "unknown".to_owned())
}

fn connection_tokens(headers: &HeaderMap) -> Vec<HeaderName> {
    headers
        .get(CONNECTION)
        .and_then(|value| value.to_str().ok())
        .map(|value| {
            value
                .split(',')
                .filter_map(|token| HeaderName::from_bytes(token.trim().as_bytes()).ok())
                .collect()
        })
        .unwrap_or_default()
}

fn is_hop_header(name: &HeaderName) -> bool {
    matches!(
        name.as_str(),
        "connection"
            | "keep-alive"
            | "proxy-authenticate"
            | "proxy-authorization"
            | "te"
            | "trailer"
            | "transfer-encoding"
            | "upgrade"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use sqlx::postgres::PgPoolOptions;

    #[test]
    fn client_ip_prefers_the_last_forwarded_hop_then_the_peer() {
        let peer: SocketAddr = "172.18.0.9:51000".parse().unwrap();
        let mut headers = HeaderMap::new();
        assert_eq!(client_ip(&headers, Some(peer)), "172.18.0.9");
        assert_eq!(client_ip(&headers, None), "unknown");
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("1.1.1.1, 203.0.113.7"),
        );
        assert_eq!(client_ip(&headers, Some(peer)), "203.0.113.7");
        headers.insert("x-forwarded-for", HeaderValue::from_static(" "));
        assert_eq!(client_ip(&headers, Some(peer)), "172.18.0.9");
    }

    async fn upstream_target() -> (String, tokio::task::JoinHandle<()>) {
        let app = axum::Router::new().fallback(|request: Request<Body>| async move {
            let (parts, body) = request.into_parts();
            let bytes = axum::body::to_bytes(body, 1024).await.unwrap();
            let mut result = format!(
                "{} {} {}",
                parts.method,
                parts.uri,
                parts.headers.get(HOST).unwrap().to_str().unwrap()
            );
            if !bytes.is_empty() {
                result.push_str(&format!(" {}", String::from_utf8_lossy(&bytes)));
            }
            result
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (format!("http://{address}"), task)
    }

    fn state(base: &str) -> Arc<AppState> {
        let database = PgPoolOptions::new()
            .connect_lazy("postgres://unused:unused@127.0.0.1/unused")
            .unwrap();
        let redis = redis::Client::open("redis://127.0.0.1/").unwrap();
        Arc::new(AppState {
            router: Router::new(database, redis.clone(), "singularitydev.xyz".into()),
            metrics: Arc::new(Metrics::new(redis)),
            client: reqwest::Client::new(),
            static_base: Url::parse(base).unwrap(),
        })
    }

    fn route(kind: &str, dynamic_url: Option<String>) -> Route {
        Route {
            project_id: "project".into(),
            deployment_id: "deployment".into(),
            slug: "slug".into(),
            deployment_type: kind.into(),
            output_prefix: None,
            app_url: dynamic_url,
        }
    }

    #[test]
    fn removes_connection_specific_headers() {
        let mut headers = HeaderMap::new();
        headers.insert(
            CONNECTION,
            HeaderValue::from_static("X-Internal, keep-alive"),
        );
        assert!(connection_tokens(&headers).contains(&HeaderName::from_static("x-internal")));
        assert!(is_hop_header(&CONNECTION));
    }

    #[tokio::test]
    async fn streams_static_and_dynamic_requests_to_the_expected_paths() {
        let (base, server) = upstream_target().await;
        let state = state(&format!("{base}/__outputs"));
        for (url, route, expected) in [
            (
                "/dashboard?utm=x",
                route("STATIC", None),
                "/__outputs/slug/index.html?utm=x",
            ),
            (
                "/assets/app.js?v=2",
                route("STATIC", None),
                "/__outputs/slug/assets/app.js?v=2",
            ),
            ("/a%2Eb", route("STATIC", None), "/__outputs/slug/a%2Eb"),
            (
                "/dashboard?utm=x",
                route("DYNAMIC", Some(base.clone())),
                "/dashboard?utm=x",
            ),
        ] {
            let request = Request::builder()
                .uri(url)
                .header(HOST, "slug.singularitydev.xyz")
                .body(Body::empty())
                .unwrap();
            let response = forward(
                state.clone(),
                request,
                route,
                Instant::now(),
                "unknown".into(),
            )
            .await
            .unwrap();
            let body = axum::body::to_bytes(response.into_body(), 1024)
                .await
                .unwrap();
            assert_eq!(
                String::from_utf8(body.to_vec()).unwrap(),
                format!("GET {expected} {}", base.trim_start_matches("http://"))
            );
        }
        let request = Request::builder()
            .method(Method::POST)
            .uri("/submit?x=1")
            .header(HOST, "dynamic.singularitydev.xyz")
            .header(CONTENT_LENGTH, "7")
            .body(Body::from("payload"))
            .unwrap();
        let response = forward(
            state,
            request,
            route("DYNAMIC", Some(base.clone())),
            Instant::now(),
            "unknown".into(),
        )
        .await
        .unwrap();
        let body = axum::body::to_bytes(response.into_body(), 1024)
            .await
            .unwrap();
        assert_eq!(
            String::from_utf8(body.to_vec()).unwrap(),
            format!(
                "POST /submit?x=1 {} payload",
                base.trim_start_matches("http://")
            )
        );
        server.abort();
    }

    #[tokio::test]
    async fn static_routes_use_the_deployment_prefix_and_keep_minio_cache_control() {
        let app = axum::Router::new().fallback(|request: Request<Body>| async move {
            let path = request.uri().to_string();
            let cache_control = if path.contains("/assets/") {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            };
            Response::builder()
                .header("cache-control", cache_control)
                .body(Body::from(path))
                .unwrap()
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let state = state(&format!("http://{address}/__outputs"));
        let mut deployment = route("STATIC", None);
        deployment.output_prefix = Some("__outputs/slug/d-1/".into());
        for (url, expected, cache_control) in [
            (
                "/dashboard?utm=x",
                "/__outputs/slug/d-1/index.html?utm=x",
                "no-cache",
            ),
            (
                "/assets/app.123.js",
                "/__outputs/slug/d-1/assets/app.123.js",
                "public, max-age=31536000, immutable",
            ),
        ] {
            let request = Request::builder()
                .uri(url)
                .header(HOST, "custom.test")
                .body(Body::empty())
                .unwrap();
            let response = forward(
                state.clone(),
                request,
                deployment.clone(),
                Instant::now(),
                "unknown".into(),
            )
            .await
            .unwrap();
            assert_eq!(response.headers()["cache-control"], cache_control);
            let body = axum::body::to_bytes(response.into_body(), 1024)
                .await
                .unwrap();
            assert_eq!(&body[..], expected.as_bytes());
        }
        server.abort();
    }

    #[tokio::test]
    async fn counts_streamed_bodies_and_stops_latency_at_the_headers() {
        let app = axum::Router::new().fallback(|| async {
            tokio::time::sleep(std::time::Duration::from_millis(60)).await;
            // No Content-Length, and the second half comes much later.
            let body = async_stream::stream! {
                yield Ok::<_, std::io::Error>(vec![b'a'; 3_000]);
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                yield Ok(vec![b'b'; 2_000]);
            };
            Response::new(Body::from_stream(body))
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let base = format!("http://{address}");
        let state = state(&base);
        let request = Request::builder()
            .uri("/stream")
            .header(HOST, "dynamic.singularitydev.xyz")
            .body(Body::empty())
            .unwrap();
        let response = forward(
            state.clone(),
            request,
            route("DYNAMIC", Some(base)),
            Instant::now(),
            "unknown".into(),
        )
        .await
        .unwrap();
        let body = axum::body::to_bytes(response.into_body(), 10_000)
            .await
            .unwrap();
        assert_eq!(body.len(), 5_000);
        let (requests, bytes, latency) = state.metrics.recorded();
        assert_eq!((requests, bytes), (1, 5_000));
        let bucket = latency.iter().position(|count| *count == 1).unwrap();
        let bound = crate::request_metrics::LATENCY_BOUNDS_MS[bucket];
        assert!(
            (60..300).contains(&bound),
            "latency bucket up to {bound} ms"
        );
        server.abort();
    }
}
