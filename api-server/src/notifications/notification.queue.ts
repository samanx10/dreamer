import { Queue } from 'bullmq';
import { createQueueConnection } from '../lib/queue';
import { logger } from '../lib/logger';

export const NOTIFICATION_QUEUE_NAME = 'notifications';

/**
 * Jobs only say "look at this row now". The truth (was it dispatched, is it
 * due, how many attempts are left) is in Postgres and is claimed atomically
 * there, so a lost job is picked up by the sweeper and a duplicate one is a
 * no-op.
 */
export type NotificationJob = { eventId: string } | { deliveryId: string };

/** Lets the transaction commit and the last buffered log lines reach the table before the message is built. */
const DISPATCH_DELAY_MS = 1_000;

let queue: Queue<NotificationJob> | null = null;

/** Created lazily so importing this never opens a Redis connection by itself. */
function getNotificationQueue(): Queue<NotificationJob> {
  queue ??= new Queue<NotificationJob>(NOTIFICATION_QUEUE_NAME, {
    connection: createQueueConnection(),
    defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
  });
  return queue;
}

/** Fire and forget: resolves nothing, throws nothing, so no caller can be held up by Redis. */
function add(name: 'dispatch' | 'deliver', data: NotificationJob, opts: { jobId: string; delay: number }): void {
  try {
    getNotificationQueue()
      .add(name, data, opts)
      .catch((err) => logger.warn('Could not enqueue a notification job, the sweeper will pick it up', { ...data, err }));
  } catch (err) {
    logger.warn('Could not enqueue a notification job, the sweeper will pick it up', { ...data, err });
  }
}

export function enqueueDispatch(eventId: string): void {
  add('dispatch', { eventId }, { jobId: `dispatch-${eventId}`, delay: DISPATCH_DELAY_MS });
}

/** `attempt` keeps the job id unique per try: BullMQ ignores an add whose id is still in the queue. */
export function enqueueDelivery(deliveryId: string, attempt: number, delayMs = 0): void {
  add('deliver', { deliveryId }, { jobId: `deliver-${deliveryId}-${attempt}`, delay: delayMs });
}

export async function closeNotificationQueue(): Promise<void> {
  await queue?.close();
  queue = null;
}
