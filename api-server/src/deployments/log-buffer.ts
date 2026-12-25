import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import type { DeploymentLog } from '../generated/prisma/client';
import type { PublicLogLine } from './deployment.types';

/**
 * Batched log writes. Every stdout chunk build-engine publishes used to cost
 * three round trips (INCR, EXPIRE, INSERT). Lines are now buffered per
 * deployment and written together, every FLUSH_INTERVAL_MS or MAX_BATCH
 * lines, whichever comes first:
 *
 *   INSERT ... ON CONFLICT DO NOTHING RETURNING   (createManyAndReturn, one statement)
 *
 * Every API process subscribed to the channel gets every line and runs this.
 * Lines carry build-engine's `lineId` and `seq`, so all of them write the same
 * row and the unique index (deploymentId, lineId) keeps one. A process whose
 * insert was skipped reads the stored rows back, so its own viewers still get
 * each line, with the id and sequence everyone else sees.
 *
 * Lines from an older build-engine image have neither. They get a sequence
 * from Redis, as before, and two processes still store them twice:
 *
 *   INCRBY deploy:seq:{id} n   -> reserves sequences end-n+1 .. end, in arrival order
 *   EXPIRE (once per deployment per process)
 *
 * Flushes of one deployment run strictly one after another (a promise chain
 * per deployment), so sequence ranges and Socket.IO emits stay in arrival
 * order and sequences stay monotonically increasing. A failed flush drops
 * that batch (logged) — log lines already travel over lossy Pub/Sub, and
 * the skipped sequence numbers leave a gap, never a reordering.
 *
 * Flushed on a deployment's terminal status (deployment.service.ts) and on
 * process shutdown (index.ts), so the last lines before "Build failed" are
 * never stuck in memory.
 */

export const LOG_FLUSH_INTERVAL_MS = 100;
export const LOG_MAX_BATCH = 50;
const SEQUENCE_TTL_SECONDS = 60 * 60 * 24 * 7;

export interface BufferedLogLine {
  level: DeploymentLog['level'];
  message: string;
  source?: string;
  lineId?: string;
  seq?: number;
}

const MAX_SEQUENCE = 2_147_483_647; // DeploymentLog.sequence is a Postgres integer

/** The line's identity, or null when it has none (old image) or it couldn't be stored. */
function identityOf(line: BufferedLogLine): { lineId: string; seq: number } | null {
  const { lineId, seq } = line;
  if (typeof lineId !== 'string' || lineId.length === 0 || lineId.length > 64) return null;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1 || seq > MAX_SEQUENCE) return null;
  return { lineId, seq };
}

type LogEmitter = (deploymentId: string, logs: PublicLogLine[]) => void;

interface Waiter {
  resolve: (log: PublicLogLine) => void;
  reject: (err: unknown) => void;
}

interface Pending {
  lines: BufferedLogLine[];
  waiters: Waiter[];
  timer: ReturnType<typeof setTimeout> | null;
}

export function sequenceKey(deploymentId: string): string {
  return `deploy:seq:${deploymentId}`;
}

function toPublicLogLine(log: DeploymentLog): PublicLogLine {
  return {
    id: log.id.toString(),
    level: log.level,
    message: log.message,
    sequence: log.sequence,
    source: log.source,
    timestamp: log.timestamp,
  };
}

export class DeploymentLogBuffer {
  private readonly pending = new Map<string, Pending>();
  private readonly chains = new Map<string, Promise<void>>();
  private readonly expirySet = new Set<string>();
  private emitter: LogEmitter | null = null;

  constructor(
    private readonly flushIntervalMs = LOG_FLUSH_INTERVAL_MS,
    private readonly maxBatch = LOG_MAX_BATCH
  ) {}

  /** Where flushed lines go live (log-relay registers Socket.IO here). Called once per batch, in sequence order. */
  setEmitter(emitter: LogEmitter | null): void {
    this.emitter = emitter;
  }

  /** Buffers one line. Resolves with the stored line once its batch is written. */
  push(deploymentId: string, line: BufferedLogLine): Promise<PublicLogLine> {
    let entry = this.pending.get(deploymentId);
    if (!entry) {
      entry = { lines: [], waiters: [], timer: null };
      this.pending.set(deploymentId, entry);
    }

    const promise = new Promise<PublicLogLine>((resolve, reject) => {
      entry.waiters.push({ resolve, reject });
    });
    // Callers that don't await (log-relay) must not cause unhandled rejections.
    promise.catch(() => undefined);
    entry.lines.push(line);

    if (entry.lines.length >= this.maxBatch) {
      void this.flush(deploymentId);
    } else if (!entry.timer) {
      entry.timer = setTimeout(() => void this.flush(deploymentId), this.flushIntervalMs);
      entry.timer.unref?.();
    }
    return promise;
  }

  /** Writes whatever is buffered for this deployment; resolves when it (and every earlier flush) is done. */
  flush(deploymentId: string): Promise<void> {
    const entry = this.pending.get(deploymentId);
    if (entry) {
      if (entry.timer) clearTimeout(entry.timer);
      this.pending.delete(deploymentId);
    }

    const previous = this.chains.get(deploymentId) ?? Promise.resolve();
    const next = previous.then(() => (entry && entry.lines.length > 0 ? this.write(deploymentId, entry) : undefined));
    this.chains.set(deploymentId, next);
    void next.finally(() => {
      if (this.chains.get(deploymentId) === next) this.chains.delete(deploymentId);
    });
    return next;
  }

  /** Flush, then forget the per-deployment EXPIRE bookkeeping (the deployment is finished). */
  async flushAndForget(deploymentId: string): Promise<void> {
    await this.flush(deploymentId);
    this.expirySet.delete(deploymentId);
  }

  async flushAll(): Promise<void> {
    const ids = new Set([...this.pending.keys(), ...this.chains.keys()]);
    await Promise.all([...ids].map((id) => this.flush(id)));
  }

  private async write(deploymentId: string, batch: Pending): Promise<void> {
    try {
      const identities = batch.lines.map(identityOf);
      const unnumbered = identities.filter((identity) => !identity).length;
      let next = unnumbered > 0 ? await this.reserveSequences(deploymentId, unnumbered) : 0;
      const data = batch.lines.map((line, i) => ({
        deploymentId,
        level: line.level,
        message: line.message,
        source: line.source,
        lineId: identities[i]?.lineId ?? null,
        sequence: identities[i]?.seq ?? next++,
      }));

      const rows = await prisma.deploymentLog.createManyAndReturn({ data, skipDuplicates: true });
      if (rows.length < data.length) {
        // Another process stored these first. ON CONFLICT waited for its
        // insert to commit, so the rows are readable now.
        const inserted = new Set(rows.map((row) => row.lineId));
        const skipped = data.flatMap(({ lineId }) => (lineId && !inserted.has(lineId) ? [lineId] : []));
        rows.push(...(await prisma.deploymentLog.findMany({ where: { deploymentId, lineId: { in: skipped } } })));
      }

      const logs = rows.map(toPublicLogLine).sort((a, b) => a.sequence - b.sequence);
      try {
        this.emitter?.(deploymentId, logs);
      } catch (err) {
        logger.error('Log emitter threw', { deploymentId, err });
      }
      const bySequence = new Map(logs.map((log) => [log.sequence, log]));
      batch.waiters.forEach((waiter, i) => {
        const log = bySequence.get(data[i]!.sequence);
        if (log) waiter.resolve(log);
        else waiter.reject(new Error('Log line was not stored'));
      });
    } catch (err) {
      logger.error('Failed to write a batch of deployment log lines — dropping it', {
        deploymentId,
        lines: batch.lines.length,
        err,
      });
      batch.waiters.forEach((w) => w.reject(err));
    }
  }

  /** Reserves `n` consecutive sequences and returns the first. */
  private async reserveSequences(deploymentId: string, n: number): Promise<number> {
    const key = sequenceKey(deploymentId);
    const end = await redis.incrby(key, n);
    if (!this.expirySet.has(deploymentId)) {
      await redis.expire(key, SEQUENCE_TTL_SECONDS);
      this.expirySet.add(deploymentId);
    }
    return end - n + 1;
  }
}

export const deploymentLogBuffer = new DeploymentLogBuffer();

export function flushDeploymentLogs(deploymentId: string): Promise<void> {
  return deploymentLogBuffer.flushAndForget(deploymentId);
}

export function flushAllDeploymentLogs(): Promise<void> {
  return deploymentLogBuffer.flushAll();
}
