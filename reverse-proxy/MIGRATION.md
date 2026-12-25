# Rust reverse proxy (default) and the Node fallback

The local engine ships two implementations of the same proxy:

- **Rust** (`src/`, `Dockerfile.rust`): the default. Both compose files build
  it unless told otherwise.
- **Node** (`index.js`, `Dockerfile`): kept as a working fallback, with the
  same behaviour, env vars and Redis keys.

Switch to Node by setting `REVERSE_PROXY_DOCKERFILE=Dockerfile` in the env
file compose reads (`.env.deploy` on a VPS, `.env.local` in laptop mode),
then rebuild the proxy:

```bash
docker compose -f docker-compose.yml --env-file .env.deploy up -d --build reverse-proxy
```

Remove the variable (or set it to `Dockerfile.rust`) to go back to Rust.

Both read the same `reverse-proxy/.env`: `PORT` (default 9000),
`BASE_DOMAIN`, `BASE_PATH` (MinIO, `http://minio:9000/dreamer-outputs/__outputs`),
`DATABASE_URL`, `REDIS_URL` and `METRICS_FLUSH_INTERVAL_MS`. They write the
same camelCase route-cache JSON under `route:{hostname}` (fields
`outputPrefix`, `appUrl`) and the same Redis metric keys the api-server rolls
up, so switching needs no data migration and both can even run side by side.
The api-server invalidates `route:{slug}.{BASE_DOMAIN}` and publishes
`route-invalidate`, which both implementations honour.

## Environment parity

Both implementations read the same optional tuning variables with the same
defaults. Change them together.

| Variable | Default | Node (`db-pool.js`, `upstream-agents.js`) | Rust (`src/db.rs`, `src/upstream.rs`) |
| --- | --- | --- | --- |
| `UPSTREAM_KEEPALIVE` | `true` | `keepAlive` on the http/https agents | `pool_max_idle_per_host(0)` when `false` |
| `UPSTREAM_MAX_SOCKETS` | `256` | `maxSockets` and `maxFreeSockets` per upstream host | `pool_max_idle_per_host` (reqwest has no cap on active connections) |
| `UPSTREAM_IDLE_TIMEOUT_MS` | `15000` | agent `timeout` (idle pooled sockets) | `pool_idle_timeout` |
| `DB_POOL_MAX` | `10` | pg `max` | `max_connections` |
| `DB_POOL_MIN` | `2` | pg `min`, opened at startup and topped up every 30 s | `min_connections`, opened at startup |
| `DB_POOL_IDLE_TIMEOUT_MS` | `300000` (`0` = never) | `idleTimeoutMillis` | `idle_timeout` |
| `DB_POOL_ACQUIRE_TIMEOUT_MS` | `10000` (`0` = default) | `connectionTimeoutMillis` | `acquire_timeout` |
| `DB_POOL_MAX_LIFETIME_MS` | `1800000` (`0` = never) | `maxLifetimeSeconds` | `max_lifetime` |

Shared behaviour that is not configurable:

- Concurrent route-cache misses for one hostname share one Redis read and at
  most one PostgreSQL query (Node: in-flight promise map in
  `route-resolver.js`; Rust: moka `try_get_with`). Failures are not cached.
- Hostnames are lowercased before the cache key and the lookup.
- `Connection`, the headers it names, `Keep-Alive` and `Proxy-Connection` are
  not forwarded upstream. nginx sends `Connection: upgrade` on every request.
- The visitor IP is the last `X-Forwarded-For` entry (nginx is the one
  trusted hop), otherwise the TCP peer address. In laptop mode there is no
  nginx, so the peer address is what counts visitors.
- Rust does not ping a pooled connection before use
  (`test_before_acquire(false)`), matching pg. It retries a lookup once if
  the connection turns out to be closed.

If Redis is unreachable, the Rust route cache allows up to 2 seconds for its
first connection, 500 ms per command, then waits 5 seconds before retrying.
Requests fall back to PostgreSQL during that cooldown.

Visitor IPs are capped at 10,000 per active in-memory bucket in both, so the
visitor metric can undercount during an unusually large burst; request and
status counts remain exact. Redis flushes are retried after failures, but a
timeout after Redis applied a transaction can duplicate observability counts.

Neither implementation proxies WebSocket upgrades yet. Apps that need
WebSockets behave the same on both.

## Latency, paths and bytes

Both proxies measure latency until the upstream's headers, count the body bytes
they pass on, and push the same `deltas` entries, which the API server's
`metrics-aggregator.ts` merges. `tests/metric-vectors.json` is run by both test
suites; add a case there when the path rules change. One difference remains:
when Redis is unreachable during a flush, Rust retries that batch and Node
drops it.

## Checks

Rust: `cargo fmt --all -- --check`, `cargo clippy --all-targets --locked -- -D warnings`
and `cargo test --locked`. The service test needs PostgreSQL and Redis
(`TEST_DATABASE_URL`, `TEST_REDIS_URL`). Node: `npm test` and `npm run test:spa`.
