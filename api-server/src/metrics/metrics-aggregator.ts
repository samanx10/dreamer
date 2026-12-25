import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import { sampleCount } from './latency-histogram';
import { limitPaths, mergeDeltas, type MergedDeltas, type PathCounts } from './metric-delta';

export const METRICS_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes — keep in sync with metrics-recorder.js

// How many members' Postgres writes run at once. Each member is 1-2 queries
// (upsert + optional GREATEST update); 8 keeps a big backlog moving without
// taking a large share of the Prisma connection pool from request traffic.
export const FLUSH_CONCURRENCY = 8;

// How many members' Redis reads go into one MULTI round trip. Bounded so a
// large backlog (e.g. after the API was down for a while) doesn't become one
// giant transaction that blocks Redis for everyone else.
export const FLUSH_READ_BATCH_SIZE = 100;

// The longest range the metrics page offers is 30 days; one more covers its edge.
export const PATH_RETENTION_DAYS = 31;
const PATH_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

const COUNTER_SUFFIXES = ['requests', 'status:2xx', 'status:3xx', 'status:4xx', 'status:5xx', 'bytes', 'rt_sum', 'rt_max'] as const;

interface ParsedMember {
  member: string;
  projectId: string;
  intervalStartMs: number;
  base: string;
}

interface MemberReading extends ParsedMember {
  requests: number;
  s2xx: number;
  s3xx: number;
  s4xx: number;
  s5xx: number;
  bytes: number;
  rtSum: number;
  rtMax: number;
  visitorCount: number;
  deltas: MergedDeltas;
}

function parseMember(member: string): ParsedMember | null {
  const separatorIndex = member.lastIndexOf(':');
  if (separatorIndex === -1) return null;

  const projectId = member.slice(0, separatorIndex);
  const intervalStartMs = Number(member.slice(separatorIndex + 1));
  if (!projectId || Number.isNaN(intervalStartMs)) return null;

  return { member, projectId, intervalStartMs, base: `metrics:${member}` };
}

/**
 * Runs `fn` over `items` with at most `limit` calls in flight. Tiny on
 * purpose — no dependency for ten lines. Never rejects: `fn` is expected to
 * handle its own errors (one member failing must not stop the sweep).
 */
export async function forEachWithConcurrency<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(runners);
}

function isForeignKeyViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = 'code' in err ? (err as { code?: unknown }).code : undefined;
  // P2003 = Prisma's FK-constraint error; 23503 = Postgres's own code, in
  // case a driver-adapter error surfaces unmapped.
  return code === 'P2003' || code === '23503';
}

/**
 * One MULTI per batch: GETDEL every counter, PFCOUNT the HLL and take the
 * proxies' delta entries, for every member in the batch. Same atomic read-and-reset semantics the old
 * per-member MULTI had, at 1 round trip per batch instead of 2 per member.
 */
async function readBatch(batch: ParsedMember[]): Promise<MemberReading[]> {
  const multi = redis.multi();
  for (const { base } of batch) {
    for (const suffix of COUNTER_SUFFIXES) multi.getdel(`${base}:${suffix}`);
    multi.pfcount(`${base}:visitors`);
    multi.lrange(`${base}:deltas`, 0, -1);
    multi.del(`${base}:deltas`);
  }
  const results = ((await multi.exec()) ?? []) as [Error | null, unknown][];

  const numbers = COUNTER_SUFFIXES.length + 1; // the counters, then PFCOUNT
  const perMember = numbers + 2; // then LRANGE and DEL
  return batch.map((parsed, i) => {
    const slice = results.slice(i * perMember, (i + 1) * perMember).map(([, v]) => v);
    const [requests, s2xx, s3xx, s4xx, s5xx, bytes, rtSum, rtMax, visitorCount] = slice.slice(0, numbers).map((v) => Number(v) || 0);
    const entries = slice[numbers];
    const deltas = mergeDeltas(Array.isArray(entries) ? (entries as string[]) : []);
    return { ...parsed, requests, s2xx, s3xx, s4xx, s5xx, bytes, rtSum, rtMax, visitorCount, deltas };
  });
}

/** Adds the paths to the interval's rows, within MAX_PATHS_PER_INTERVAL. */
async function writePaths(projectId: string, intervalStart: Date, paths: ReadonlyMap<string, PathCounts>): Promise<void> {
  const stored = await prisma.projectPathMetric.findMany({ where: { projectId, intervalStart }, select: { path: true } });
  const rows = [...limitPaths(paths, new Set(stored.map((row) => row.path)))];
  await prisma.$executeRaw`
    INSERT INTO "ProjectPathMetric" ("projectId", "intervalStart", "path", "requestCount", "status4xx", "status5xx")
    SELECT ${projectId}::uuid, ${intervalStart}, * FROM unnest(
      ${rows.map(([path]) => path)}::text[],
      ${rows.map(([, counts]) => counts[0])}::int[],
      ${rows.map(([, counts]) => counts[1])}::int[],
      ${rows.map(([, counts]) => counts[2])}::int[]
    )
    ON CONFLICT ("projectId", "intervalStart", "path") DO UPDATE SET
      "requestCount" = "ProjectPathMetric"."requestCount" + EXCLUDED."requestCount",
      "status4xx" = "ProjectPathMetric"."status4xx" + EXCLUDED."status4xx",
      "status5xx" = "ProjectPathMetric"."status5xx" + EXCLUDED."status5xx"
  `;
}

let lastPathCleanupAt = 0;

/** Deletes path rows no range can show any more, about once an hour. */
async function deleteExpiredPaths(now: number): Promise<void> {
  if (now - lastPathCleanupAt < PATH_CLEANUP_INTERVAL_MS) return;
  lastPathCleanupAt = now;
  try {
    const before = new Date(now - PATH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await prisma.projectPathMetric.deleteMany({ where: { intervalStart: { lt: before } } });
  } catch (err) {
    logger.error('Failed to delete expired path metrics', { err });
  }
}

async function writeReading(r: MemberReading): Promise<void> {
  const intervalStart = new Date(r.intervalStartMs);

  await prisma.projectMetricInterval.upsert({
    where: { projectId_intervalStart: { projectId: r.projectId, intervalStart } },
    create: {
      projectId: r.projectId,
      intervalStart,
      requestCount: r.requests,
      visitorCount: r.visitorCount,
      status2xx: r.s2xx,
      status3xx: r.s3xx,
      status4xx: r.s4xx,
      status5xx: r.s5xx,
      bytesTransferred: BigInt(r.bytes),
      responseTimeSumMs: BigInt(r.rtSum),
      responseTimeMaxMs: r.rtMax,
    },
    update: {
      requestCount: { increment: r.requests },
      // visitors is NOT a plain counter: PFCOUNT is the interval's current
      // cumulative cardinality (read non-destructively), so SET, never add.
      visitorCount: { set: r.visitorCount },
      status2xx: { increment: r.s2xx },
      status3xx: { increment: r.s3xx },
      status4xx: { increment: r.s4xx },
      status5xx: { increment: r.s5xx },
      bytesTransferred: { increment: BigInt(r.bytes) },
      responseTimeSumMs: { increment: BigInt(r.rtSum) },
      // responseTimeMaxMs and latencyHistogram: merged in SQL below. A later
      // flush's max can be lower than an earlier one's, and histograms add
      // up bucket by bucket.
    },
  });

  const { histogram, paths } = r.deltas;
  if (r.rtMax > 0 || sampleCount(histogram) > 0) {
    // No samples (an older proxy): leave the histogram as it is, empty
    // meaning "not measured", rather than writing a row of zeros.
    const added = sampleCount(histogram) > 0 ? histogram : [];
    await prisma.$executeRaw`
      UPDATE "ProjectMetricInterval"
      SET "responseTimeMaxMs" = GREATEST("responseTimeMaxMs", ${r.rtMax}),
          "latencyHistogram" = COALESCE((
            SELECT array_agg(COALESCE(stored, 0) + COALESCE(added, 0) ORDER BY bucket)
            FROM unnest("latencyHistogram", ${added}::int[]) WITH ORDINALITY AS merged(stored, added, bucket)
          ), ARRAY[]::int[])
      WHERE "projectId" = ${r.projectId}::uuid AND "intervalStart" = ${intervalStart}
    `;
  }
  if (paths.size > 0) await writePaths(r.projectId, intervalStart, paths);
}

/**
 * The ONLY consumer of the Redis keys reverse-proxy's
 * metrics-recorder.js writes. Key layout (must stay in sync with
 * metrics-recorder.js):
 *
 *   metrics:active-intervals                           Set<"{projectId}:{intervalStart}">
 *   metrics:{projectId}:{intervalStart}:requests        INCR counter
 *   metrics:{projectId}:{intervalStart}:visitors        PFADD HyperLogLog (approx unique client IPs)
 *   metrics:{projectId}:{intervalStart}:status:2xx..5xx INCRBY counters
 *   metrics:{projectId}:{intervalStart}:bytes           INCRBY (response body bytes)
 *   metrics:{projectId}:{intervalStart}:rt_sum          INCRBY (response time ms, summed)
 *   metrics:{projectId}:{intervalStart}:rt_max          plain SET, replaced when a slower request is seen
 *   metrics:{projectId}:{intervalStart}:deltas          RPUSH, one JSON entry per proxy flush (latency histogram, top paths; see metric-delta.ts)
 *
 * `intervalStart` is the epoch-ms start of the 5-minute window, so splitting
 * a member on its LAST ':' is unambiguous.
 *
 * Shape of one sweep:
 *   1. SMEMBERS once.
 *   2. Per batch of FLUSH_READ_BATCH_SIZE members: one MULTI that GETDELs
 *      every counter and PFCOUNTs every HLL (pipelined reads).
 *   3. Postgres writes for that batch with at most FLUSH_CONCURRENCY in
 *      flight.
 *   4. One pipeline of cleanup: closed intervals drop their HLL + set
 *      member; members whose project no longer exists (FK violation) drop
 *      all their keys, so they stop failing every flush until the 1h TTL.
 *
 * Run on an interval from src/index.ts.
 */
export async function flushMetrics(now: number = Date.now()): Promise<void> {
  await deleteExpiredPaths(now);

  const members = await redis.smembers('metrics:active-intervals');
  if (members.length === 0) return;

  const parsed = members.map(parseMember).filter((m): m is ParsedMember => m !== null);

  for (let start = 0; start < parsed.length; start += FLUSH_READ_BATCH_SIZE) {
    const batch = parsed.slice(start, start + FLUSH_READ_BATCH_SIZE);

    let readings: MemberReading[];
    try {
      readings = await readBatch(batch);
    } catch (err) {
      // Redis failed mid-sweep: nothing was read (MULTI is all-or-nothing),
      // so nothing is lost — the next flush picks these members up again.
      logger.error('Failed to read metrics batch from Redis', { err, batchSize: batch.length });
      continue;
    }

    const closed: ParsedMember[] = [];
    const orphaned: ParsedMember[] = [];

    await forEachWithConcurrency(readings, FLUSH_CONCURRENCY, async (reading) => {
      try {
        await writeReading(reading);
        if (now >= reading.intervalStartMs + METRICS_INTERVAL_MS) closed.push(reading);
      } catch (err) {
        if (isForeignKeyViolation(err)) {
          logger.warn('Dropping metrics for a project that no longer exists', {
            member: reading.member,
            projectId: reading.projectId,
          });
          orphaned.push(reading);
          return;
        }
        // Anything else: log and leave the member in the set. (Counters
        // already GETDEL'd for this flush are lost — same as before; this is
        // observability data, not billing data.)
        logger.error('Failed to flush metrics interval', { member: reading.member, err });
      }
    });

    if (closed.length === 0 && orphaned.length === 0) continue;

    try {
      const cleanup = redis.pipeline();
      for (const m of closed) {
        cleanup.del(`${m.base}:visitors`);
        cleanup.srem('metrics:active-intervals', m.member);
      }
      for (const m of orphaned) {
        cleanup.del(`${m.base}:visitors`, `${m.base}:deltas`, ...COUNTER_SUFFIXES.map((suffix) => `${m.base}:${suffix}`));
        cleanup.srem('metrics:active-intervals', m.member);
      }
      await cleanup.exec();
    } catch (err) {
      // Harmless to retry next sweep: closed rows re-upsert with zero deltas
      // and the same final visitor count.
      logger.error('Failed to clean up flushed metrics keys', { err });
    }
  }
}
