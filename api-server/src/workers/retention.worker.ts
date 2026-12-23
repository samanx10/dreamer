import { Queue, Worker } from 'bullmq';
import { createQueueConnection } from '../lib/queue';
import { logger } from '../lib/logger';
import { runRetentionSweep } from '../deployments/retention';

/**
 * Deployment output retention, as a BullMQ repeatable job on its own
 * `retention` queue (same connection rules as lib/queue.ts's build queue).
 * A job scheduler — not a setInterval — so that with several processes
 * running workers the sweep still runs once per interval, not once per
 * process. The sweep itself is idempotent and takes each project's switch
 * lock, so an overlap would only waste work.
 */

export const RETENTION_QUEUE_NAME = 'retention';
const RETENTION_SCHEDULER_ID = 'retention-sweep';
const RETENTION_EVERY_MS = 6 * 60 * 60 * 1000; // every 6 hours

let retentionQueue: Queue | null = null;

function getRetentionQueue(): Queue {
  retentionQueue ??= new Queue(RETENTION_QUEUE_NAME, {
    connection: createQueueConnection(),
    defaultJobOptions: { removeOnComplete: { count: 50 }, removeOnFail: { count: 100 } },
  });
  return retentionQueue;
}

/** Idempotent: upserting the scheduler leaves exactly one repeatable job. */
export async function scheduleRetention(): Promise<void> {
  await getRetentionQueue().upsertJobScheduler(RETENTION_SCHEDULER_ID, { every: RETENTION_EVERY_MS }, { name: 'sweep' });
}

export function startRetentionWorker(): Worker {
  const worker = new Worker(
    RETENTION_QUEUE_NAME,
    async () => {
      const result = await runRetentionSweep();
      logger.info('Retention sweep finished', { source: 'retention-worker', ...result });
      return result;
    },
    { connection: createQueueConnection(), concurrency: 1 }
  );

  worker.on('failed', (_job, err) => logger.error('Retention sweep failed', { source: 'retention-worker', err }));
  worker.on('error', (err) => logger.error('Retention worker error', { source: 'retention-worker', err }));

  scheduleRetention().catch((err) => logger.error('Failed to schedule the retention sweep', { err }));
  return worker;
}
