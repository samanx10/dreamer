use redis::RedisResult;
use std::collections::{HashMap, HashSet};
use std::mem;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex as AsyncMutex;

const WINDOW_MS: u64 = 5 * 60 * 1000;
const KEY_TTL_SECONDS: i64 = 60 * 60;
const MAX_VISITORS_PER_BUCKET: usize = 10_000;

#[derive(Default)]
struct Bucket {
    requests: u64,
    statuses: [u64; 4],
    bytes: u64,
    rt_sum: u64,
    rt_max: u64,
    visitor_ips: HashSet<String>,
}

impl Bucket {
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

    pub fn record(
        &self,
        project_id: &str,
        client_ip: &str,
        status: u16,
        elapsed_ms: u64,
        bytes: u64,
    ) {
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
        let status_index = match status {
            200..=299 => 0,
            300..=399 => 1,
            400..=499 => 2,
            _ => 3,
        };
        bucket.statuses[status_index] += 1;
        bucket.bytes = bucket.bytes.saturating_add(bytes);
        bucket.rt_sum = bucket.rt_sum.saturating_add(elapsed_ms);
        bucket.rt_max = bucket.rt_max.max(elapsed_ms);
        if bucket.visitor_ips.len() < MAX_VISITORS_PER_BUCKET {
            bucket.visitor_ips.insert(client_ip.to_owned());
        }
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
            metrics.record("project", &format!("visitor-{index}"), 200, 12, 5);
        }
        let buckets = metrics.buckets.lock().unwrap();
        let bucket = buckets.values().next().unwrap();
        assert_eq!(bucket.requests, 10_100);
        assert_eq!(bucket.visitor_ips.len(), MAX_VISITORS_PER_BUCKET);
    }
}
