use crate::request_metrics::{latency_bucket, normalize_path, LATENCY_BUCKETS};
use redis::RedisResult;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::mem;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex as AsyncMutex;

const WINDOW_MS: u64 = 5 * 60 * 1000;
const KEY_TTL_SECONDS: i64 = 60 * 60;
// Memory bounds for one project-interval between two flushes. Beyond them,
// further paths count as "other". metrics-recorder.js has the same numbers.
const MAX_VISITORS_PER_BUCKET: usize = 10_000;
const MAX_PATHS_PER_BUCKET: usize = 200;
const MAX_PATHS_PER_FLUSH: usize = 50;

/// Requests, 4xx responses, 5xx responses.
type PathCounts = [u64; 3];

fn add_counts(target: &mut PathCounts, extra: PathCounts) {
    for (current, incoming) in target.iter_mut().zip(extra) {
        *current += incoming;
    }
}

/// One finished request.
pub struct Sample<'a> {
    pub client_ip: &'a str,
    pub status: u16,
    /// Until the response was complete.
    pub elapsed_ms: u64,
    /// Until the response headers were ready.
    pub latency_ms: u64,
    /// Response body bytes.
    pub bytes: u64,
    /// The request target as the client sent it.
    pub url: &'a str,
}

#[derive(Default)]
struct Bucket {
    requests: u64,
    statuses: [u64; 4],
    bytes: u64,
    rt_sum: u64,
    rt_max: u64,
    visitor_ips: HashSet<String>,
    latency: [u64; LATENCY_BUCKETS],
    paths: HashMap<String, PathCounts>,
    other_paths: PathCounts,
}

impl Bucket {
    fn add_path(&mut self, path: String, counts: PathCounts) {
        if let Some(existing) = self.paths.get_mut(&path) {
            add_counts(existing, counts);
        } else if self.paths.len() < MAX_PATHS_PER_BUCKET {
            self.paths.insert(path, counts);
        } else {
            add_counts(&mut self.other_paths, counts);
        }
    }

    /// The latency histogram and top paths of one flush, as one JSON string.
    /// metrics-recorder.js's `encodeDelta` documents the format and why it is
    /// one list entry instead of many counters.
    fn delta(&self) -> Option<String> {
        if self.paths.is_empty() && self.latency.iter().all(|count| *count == 0) {
            return None;
        }
        let mut ranked: Vec<(&String, &PathCounts)> = self.paths.iter().collect();
        ranked.sort_unstable_by(|(a, x), (b, y)| y[0].cmp(&x[0]).then_with(|| a.cmp(b)));
        let mut other = self.other_paths;
        for (_, counts) in ranked.iter().skip(MAX_PATHS_PER_FLUSH) {
            add_counts(&mut other, **counts);
        }
        let latency: Vec<_> = self
            .latency
            .iter()
            .enumerate()
            .filter(|(_, count)| **count > 0)
            .map(|(index, count)| json!([index, count]))
            .collect();
        let paths: Vec<_> = ranked
            .iter()
            .take(MAX_PATHS_PER_FLUSH)
            .map(|(path, counts)| json!([path, counts[0], counts[1], counts[2]]))
            .collect();
        Some(json!({ "v": 1, "lat": latency, "paths": paths, "other": other }).to_string())
    }

    fn merge(&mut self, other: Bucket) {
        self.requests += other.requests;
        for (current, incoming) in self.statuses.iter_mut().zip(other.statuses) {
            *current += incoming;
        }
        self.bytes += other.bytes;
        self.rt_sum += other.rt_sum;
        self.rt_max = self.rt_max.max(other.rt_max);
        for ip in other.visitor_ips {
            if self.visitor_ips.len() < MAX_VISITORS_PER_BUCKET {
                self.visitor_ips.insert(ip);
            }
        }
        for (current, incoming) in self.latency.iter_mut().zip(other.latency) {
            *current += incoming;
        }
        for (path, counts) in other.paths {
            self.add_path(path, counts);
        }
        add_counts(&mut self.other_paths, other.other_paths);
    }
}

pub struct Metrics {
    buckets: Mutex<HashMap<String, Bucket>>,
    redis_client: redis::Client,
    redis_connection: AsyncMutex<Option<redis::aio::ConnectionManager>>,
}

impl Metrics {
    pub fn new(redis_client: redis::Client) -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
            redis_client,
            redis_connection: AsyncMutex::new(None),
        }
    }

    pub fn record(&self, project_id: &str, sample: Sample<'_>) {
        let path = normalize_path(sample.url);
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let member = format!("{project_id}:{}", now_ms / WINDOW_MS * WINDOW_MS);
        let mut buckets = self
            .buckets
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let bucket = buckets.entry(member).or_default();
        bucket.requests += 1;
        let status_index = match sample.status {
            200..=299 => 0,
            300..=399 => 1,
            400..=499 => 2,
            _ => 3,
        };
        bucket.statuses[status_index] += 1;
        bucket.bytes = bucket.bytes.saturating_add(sample.bytes);
        bucket.rt_sum = bucket.rt_sum.saturating_add(sample.elapsed_ms);
        bucket.rt_max = bucket.rt_max.max(sample.elapsed_ms);
        if bucket.visitor_ips.len() < MAX_VISITORS_PER_BUCKET {
            bucket.visitor_ips.insert(sample.client_ip.to_owned());
        }
        bucket.latency[latency_bucket(sample.latency_ms)] += 1;
        let counts = [
            1,
            u64::from(status_index == 2),
            u64::from(status_index == 3),
        ];
        bucket.add_path(path, counts);
    }

    /// Requests, bytes, latency histogram: for tests of the code that records.
    #[cfg(test)]
    pub(crate) fn recorded(&self) -> (u64, u64, Vec<u64>) {
        let buckets = self.buckets.lock().unwrap();
        let mut total = (0, 0, vec![0; LATENCY_BUCKETS]);
        for bucket in buckets.values() {
            total.0 += bucket.requests;
            total.1 += bucket.bytes;
            for (sum, count) in total.2.iter_mut().zip(bucket.latency) {
                *sum += count;
            }
        }
        total
    }

    async fn connection(&self) -> RedisResult<redis::aio::ConnectionManager> {
        let mut guard = self.redis_connection.lock().await;
        if let Some(connection) = guard.as_ref() {
            return Ok(connection.clone());
        }
        let connection = redis::aio::ConnectionManager::new(self.redis_client.clone()).await?;
        *guard = Some(connection.clone());
        Ok(connection)
    }

    /// The caller uses one worker, so snapshots cannot overlap. On a failed
    /// atomic Redis transaction, the snapshot is merged back for retry.
    pub async fn flush(&self) -> RedisResult<()> {
        let snapshot = {
            let mut buckets = self
                .buckets
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            mem::take(&mut *buckets)
        };
        if snapshot.is_empty() {
            return Ok(());
        }
        let result = self.flush_snapshot(&snapshot).await;
        if result.is_err() {
            let mut buckets = self
                .buckets
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            for (member, bucket) in snapshot {
                buckets.entry(member).or_default().merge(bucket);
            }
        }
        result
    }

    async fn flush_snapshot(&self, snapshot: &HashMap<String, Bucket>) -> RedisResult<()> {
        let mut connection = tokio::time::timeout(Duration::from_secs(2), self.connection())
            .await
            .unwrap_or_else(|_| Err(redis_timeout()))?;
        let mut pipeline = redis::pipe();
        pipeline.atomic();
        for (member, bucket) in snapshot {
            let base = format!("metrics:{member}");
            pipeline
                .cmd("SADD")
                .arg("metrics:active-intervals")
                .arg(member)
                .ignore();
            pipeline
                .cmd("EXPIRE")
                .arg("metrics:active-intervals")
                .arg(KEY_TTL_SECONDS)
                .ignore();
            for (suffix, amount) in [
                ("requests", bucket.requests),
                ("status:2xx", bucket.statuses[0]),
                ("status:3xx", bucket.statuses[1]),
                ("status:4xx", bucket.statuses[2]),
                ("status:5xx", bucket.statuses[3]),
                ("bytes", bucket.bytes),
                ("rt_sum", bucket.rt_sum),
            ] {
                if amount > 0 {
                    let key = format!("{base}:{suffix}");
                    pipeline.cmd("INCRBY").arg(&key).arg(amount).ignore();
                    // API-server uses GETDEL, so every recreated key needs TTL.
                    pipeline
                        .cmd("EXPIRE")
                        .arg(&key)
                        .arg(KEY_TTL_SECONDS)
                        .ignore();
                }
            }
            if !bucket.visitor_ips.is_empty() {
                let key = format!("{base}:visitors");
                pipeline
                    .cmd("PFADD")
                    .arg(&key)
                    .arg(bucket.visitor_ips.iter().collect::<Vec<_>>())
                    .ignore();
                pipeline
                    .cmd("EXPIRE")
                    .arg(&key)
                    .arg(KEY_TTL_SECONDS)
                    .ignore();
            }
            if let Some(delta) = bucket.delta() {
                let key = format!("{base}:deltas");
                pipeline.cmd("RPUSH").arg(&key).arg(delta).ignore();
                pipeline
                    .cmd("EXPIRE")
                    .arg(&key)
                    .arg(KEY_TTL_SECONDS)
                    .ignore();
            }
        }
        let _: () = tokio::time::timeout(
            Duration::from_secs(2),
            pipeline.query_async(&mut connection),
        )
        .await
        .unwrap_or_else(|_| Err(redis_timeout()))?;

        // Redis evaluates this as one command. A second replica cannot
        // overwrite a higher response-time maximum with a lower value.
        let script = redis::Script::new(
            "local old = tonumber(redis.call('GET', KEYS[1]) or '0'); \
             if tonumber(ARGV[1]) > old then redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]); \
             return tonumber(ARGV[1]); end; return old",
        );
        for (member, bucket) in snapshot {
            if bucket.rt_max > 0 {
                let key = format!("metrics:{member}:rt_max");
                let outcome: RedisResult<i64> = tokio::time::timeout(
                    Duration::from_millis(500),
                    script
                        .key(key)
                        .arg(bucket.rt_max)
                        .arg(KEY_TTL_SECONDS)
                        .invoke_async(&mut connection),
                )
                .await
                .unwrap_or_else(|_| Err(redis_timeout()));
                if let Err(error) = outcome {
                    tracing::warn!(%error, "response-time maximum update failed");
                }
            }
        }
        Ok(())
    }
}

fn redis_timeout() -> redis::RedisError {
    redis::RedisError::from((redis::ErrorKind::IoError, "metrics Redis timeout"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_without_redis_io_and_caps_visitor_memory() {
        let metrics = Metrics::new(redis::Client::open("redis://127.0.0.1/").unwrap());
        for index in 0..10_100 {
            metrics.record(
                "project",
                Sample {
                    client_ip: &format!("visitor-{index}"),
                    status: 200,
                    elapsed_ms: 12,
                    latency_ms: 12,
                    bytes: 5,
                    url: "/",
                },
            );
        }
        let buckets = metrics.buckets.lock().unwrap();
        let bucket = buckets.values().next().unwrap();
        assert_eq!(bucket.requests, 10_100);
        assert_eq!(bucket.visitor_ips.len(), MAX_VISITORS_PER_BUCKET);
    }

    /// request-metrics.test.js records the same requests and expects the same JSON.
    #[test]
    fn delta_matches_the_node_recorder() {
        let metrics = Metrics::new(redis::Client::open("redis://127.0.0.1/").unwrap());
        for (status, latency_ms, url) in [
            (200, 3, "/blog/8431?draft=1"),
            (404, 3, "/blog/99"),
            (502, 250, "/"),
            (200, 40_000, "/"),
            (200, 6, "/about"),
        ] {
            metrics.record(
                "project",
                Sample {
                    client_ip: "203.0.113.1",
                    status,
                    elapsed_ms: latency_ms,
                    latency_ms,
                    bytes: 0,
                    url,
                },
            );
        }
        let buckets = metrics.buckets.lock().unwrap();
        let delta: serde_json::Value =
            serde_json::from_str(&buckets.values().next().unwrap().delta().unwrap()).unwrap();
        assert_eq!(
            delta,
            json!({
                "v": 1,
                "lat": [[2, 2], [5, 1], [16, 1], [30, 1]],
                "paths": [["/", 2, 0, 1], ["/blog/:id", 2, 1, 0], ["/about", 1, 0, 0]],
                "other": [0, 0, 0],
            })
        );
    }

    #[test]
    fn random_paths_stay_bounded_and_keep_their_totals() {
        let mut bucket = Bucket::default();
        for index in 0..5_000 {
            bucket.add_path(format!("/scan-{index}"), [1, 1, 0]);
        }
        let mut retried = Bucket::default();
        retried.add_path("/home".into(), [9_000, 0, 1]);
        retried.merge(bucket);
        assert_eq!(retried.paths.len(), MAX_PATHS_PER_BUCKET);
        let delta: serde_json::Value = serde_json::from_str(&retried.delta().unwrap()).unwrap();
        let paths = delta["paths"].as_array().unwrap();
        assert_eq!(paths.len(), MAX_PATHS_PER_FLUSH);
        assert_eq!(paths[0], json!(["/home", 9_000, 0, 1]));
        assert_eq!(delta["other"], json!([4_951, 4_951, 0]));
    }
}
