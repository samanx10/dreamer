import type { NotificationEvent } from '../generated/prisma/client';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { publishUserEvent } from '../realtime/user-events';
import { processDelivery } from './delivery';
import { toPublicNotification } from './inbox.service';
import { enqueueDelivery } from './notification.queue';
import { deploymentPayload } from './payload';

/**
 * Turns one outbox row into a bell entry and one delivery per channel, exactly
 * once: the transaction starts by claiming `dispatchedAt`, which only one of
 * several workers can win, and everything the event produces is written in it.
 */
export async function dispatchEvent(eventId: string): Promise<void> {
  const event = await prisma.notificationEvent.findUnique({ where: { id: eventId }, include: { project: true, deployment: true } });
  if (!event || event.dispatchedAt || !event.deployment) return;
  const { project, deployment } = event;

  // A build that was running while its project was deleted fails; nobody needs to hear it.
  if (project.deletedAt) {
    await prisma.notificationEvent.updateMany({ where: { id: eventId, dispatchedAt: null }, data: { dispatchedAt: new Date() } });
    return;
  }

  const payload = await deploymentPayload(event, project, deployment);

  const result = await prisma.$transaction(async (tx) => {
    const { count } = await tx.notificationEvent.updateMany({
      where: { id: eventId, dispatchedAt: null },
      data: { dispatchedAt: new Date(), payload: payload as object },
    });
    if (count === 0) return null;

    const notification = await tx.notification.create({ data: { eventId, userId: project.userId }, include: { event: true } });
    const channels = await tx.notificationChannel.findMany({
      where: { projectId: project.id, enabled: true, ...wants(event) },
      select: { id: true },
    });
    const deliveries = await tx.notificationDelivery.createManyAndReturn({
      data: channels.map((channel) => ({ eventId, channelId: channel.id, nextAttemptAt: new Date() })),
      select: { id: true },
    });
    return { notification, deliveries };
  });
  if (!result) return;

  publishUserEvent(project.userId, 'notification', { kind: 'created', notification: toPublicNotification(result.notification) });
  for (const delivery of result.deliveries) enqueueDelivery(delivery.id, 1);
}

function wants(event: NotificationEvent) {
  return event.type === 'DEPLOYMENT_FAILED' ? { notifyOnFailure: true } : { notifyOnSuccess: true };
}

/** Old enough that the queue has clearly not got to it. */
const SWEEP_AFTER_MS = 30_000;
/** News older than this is no longer news: an event stuck for a day is dropped, not sent. */
const SWEEP_MAX_AGE_MS = 24 * 60 * 60_000;
const SWEEP_BATCH = 50;
const SWEEP_CONCURRENCY = 5;

async function forEachLimited(ids: string[], work: (id: string) => Promise<void>): Promise<void> {
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      await work(id).catch((err) => logger.error('Notification sweep: one item failed', { id, err }));
    }
  };
  await Promise.all(Array.from({ length: SWEEP_CONCURRENCY }, worker));
}

/**
 * Picks up whatever the queue lost: events never dispatched, retries whose job
 * is gone, and sends whose worker died. Needs only Postgres, so notifications
 * keep going out while Redis is down. Safe in every process at once, since each
 * item is claimed before any work.
 */
export async function sweepNotifications(now = Date.now()): Promise<void> {
  const overdue = new Date(now - SWEEP_AFTER_MS);
  const events = await prisma.notificationEvent.findMany({
    where: { dispatchedAt: null, type: { not: 'TEST' }, createdAt: { lt: overdue, gt: new Date(now - SWEEP_MAX_AGE_MS) } },
    orderBy: { createdAt: 'asc' },
    take: SWEEP_BATCH,
    select: { id: true },
  });
  await forEachLimited(events.map((e) => e.id), dispatchEvent);

  const deliveries = await prisma.notificationDelivery.findMany({
    where: {
      OR: [
        { status: 'PENDING', nextAttemptAt: { lt: overdue } },
        { status: 'SENDING', lockedUntil: { lt: new Date(now) } },
      ],
    },
    orderBy: { createdAt: 'asc' },
    take: SWEEP_BATCH,
    select: { id: true },
  });
  await forEachLimited(deliveries.map((d) => d.id), (id) => processDelivery(id));
}

const RETENTION_MS = 90 * 24 * 60 * 60_000;

/** Deleting an event takes its deliveries, attempts and bell entry with it. */
export async function pruneNotifications(now = Date.now()): Promise<number> {
  const { count } = await prisma.notificationEvent.deleteMany({ where: { createdAt: { lt: new Date(now - RETENTION_MS) } } });
  return count;
}
