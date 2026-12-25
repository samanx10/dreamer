import { pathToFileURL } from 'node:url';
import { Worker, type Job } from 'bullmq';
import { createQueueConnection } from '../lib/queue';
import { logger, runWithContext } from '../lib/logger';
import { processDelivery } from './delivery';
import { dispatchEvent, pruneNotifications, sweepNotifications } from './dispatch';
import { closeNotificationQueue, NOTIFICATION_QUEUE_NAME, type NotificationJob } from './notification.queue';

/** Sends wait on other people's servers, so a few run side by side. */
const CONCURRENCY = 5;
const SWEEP_EVERY_MS = 60_000;
const PRUNE_EVERY_MS = 6 * 60 * 60_000;

/**
 * Consumes `notifications` jobs and runs the sweeper. A failed job isn't
 * retried by BullMQ: the row still says what's due, and the sweeper acts on it.
 *
 * The sweeper is a plain interval on Postgres, not a BullMQ schedule: it is
 * what works when Redis doesn't, and costs no Redis commands. For the same
 * reason an idle worker polls Redis once a minute instead of every 5 seconds
 * (a new job still wakes it at once).
 */
export function startNotificationWorker() {
  const worker = new Worker<NotificationJob>(
    NOTIFICATION_QUEUE_NAME,
    (job: Job<NotificationJob>) =>
      runWithContext({ correlationId: String(job.id), source: 'notification-worker' }, () =>
        'eventId' in job.data ? dispatchEvent(job.data.eventId) : processDelivery(job.data.deliveryId)
      ),
    { connection: createQueueConnection(), concurrency: CONCURRENCY, drainDelay: 60, stalledInterval: 5 * 60_000 }
  );
  worker.on('failed', (job, err) => logger.warn('Notification job failed, the sweeper will retry it', { source: 'notification-worker', job: job?.data, err }));
  worker.on('error', (err) => logger.error('Worker-level error', { source: 'notification-worker', err }));

  let sweeping: Promise<void> | null = null;
  const sweep = () => {
    sweeping ??= sweepNotifications()
      .catch((err) => logger.error('Notification sweep failed', { source: 'notification-worker', err }))
      .finally(() => {
        sweeping = null;
      });
  };
  const prune = () =>
    void pruneNotifications()
      .then((count) => count > 0 && logger.info('Deleted old notifications', { source: 'notification-worker', count }))
      .catch((err) => logger.error('Deleting old notifications failed', { source: 'notification-worker', err }));

  const timers = [setInterval(sweep, SWEEP_EVERY_MS), setInterval(prune, PRUNE_EVERY_MS)];
  const firstSweep = setTimeout(() => {
    sweep();
    prune();
  }, 20_000);

  logger.info(`Starting up, connecting to "${NOTIFICATION_QUEUE_NAME}"`, { source: 'notification-worker', concurrency: CONCURRENCY });

  return {
    /** Waits for sends in progress (each is bounded to seconds). */
    async close(): Promise<void> {
      timers.forEach(clearInterval);
      clearTimeout(firstSweep);
      await Promise.all([worker.close(), sweeping]);
      await closeNotificationQueue();
    },
  };
}

// `npm run notification-worker` runs it standalone, for setups that set
// RUN_NOTIFICATION_WORKER_IN_API=false.
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const worker = startNotificationWorker();
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, closing gracefully`, { source: 'notification-worker' });
    await worker.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
