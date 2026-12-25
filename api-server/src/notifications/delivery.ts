import type { NotificationDelivery } from '../generated/prisma/client';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { enqueueDelivery } from './notification.queue';
import type { NotificationPayload } from './notification.types';
import { sendToChannel, type SendResult } from './senders';

/**
 * Sends one delivery, once at a time. The row is the lock: a worker owns it
 * only after the conditional UPDATE to SENDING, which Postgres lets exactly
 * one of several contenders win. If that worker dies mid-send, the claim runs
 * out and the sweeper tries again. The receiver may then see a repeat, with
 * the same delivery id.
 */

/** Waits after a failed attempt: 6 attempts over about 2 hours 35 minutes. */
export const RETRY_DELAYS_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
/** A receiver's Retry-After is respected up to this. */
const MAX_RETRY_AFTER_MS = 60 * 60_000;
/** Longer than any attempt can take (senders.ts gives up after 10 seconds). */
const LOCK_MS = 60_000;
/** A delayed job may fire a hair before the timestamp it was computed from. */
const CLOCK_SLACK_MS = 2_000;

function retryDelay(roundAttempts: number, retryAfterMs: number | null): number {
  const base = RETRY_DELAYS_MS[roundAttempts - 1]!;
  // Up to 10% later, so everything that failed together doesn't come back together.
  const jittered = base + Math.random() * base * 0.1;
  return Math.round(Math.max(jittered, Math.min(retryAfterMs ?? 0, MAX_RETRY_AFTER_MS)));
}

async function claim(deliveryId: string): Promise<boolean> {
  const now = Date.now();
  const { count } = await prisma.notificationDelivery.updateMany({
    where: {
      id: deliveryId,
      OR: [
        { status: 'PENDING', nextAttemptAt: { lte: new Date(now + CLOCK_SLACK_MS) } },
        { status: 'SENDING', lockedUntil: { lt: new Date(now) } },
      ],
    },
    data: {
      status: 'SENDING',
      lockedUntil: new Date(now + LOCK_MS),
      nextAttemptAt: null,
      attemptCount: { increment: 1 },
      roundAttempts: { increment: 1 },
    },
  });
  return count === 1;
}

/** Writes the attempt and the delivery's next state together. A no-op if the claim was lost meanwhile. */
async function record(delivery: NotificationDelivery, result: SendResult, durationMs: number, retryDelayMs: number | null): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.notificationDelivery.updateMany({
      where: { id: delivery.id, status: 'SENDING', attemptCount: delivery.attemptCount },
      data: {
        status: result.ok ? 'DELIVERED' : retryDelayMs === null ? 'FAILED' : 'PENDING',
        lockedUntil: null,
        nextAttemptAt: retryDelayMs === null ? null : new Date(Date.now() + retryDelayMs),
        deliveredAt: result.ok ? new Date() : null,
      },
    });
    if (count === 0) return false;
    await tx.notificationDeliveryAttempt.create({
      data: {
        deliveryId: delivery.id,
        number: delivery.attemptCount,
        ok: result.ok,
        responseStatus: result.responseStatus,
        responseBody: result.responseBody,
        error: result.error,
        durationMs,
      },
    });
    return true;
  });
}

/**
 * One attempt at a due delivery. Does nothing if it isn't due, is finished, or
 * another worker has it. `retry: false` is for "Send test", which reports its
 * one result to the person waiting.
 */
export async function processDelivery(deliveryId: string, { retry = true }: { retry?: boolean } = {}): Promise<void> {
  if (!(await claim(deliveryId))) return;

  const delivery = await prisma.notificationDelivery.findUnique({
    where: { id: deliveryId },
    include: {
      event: true,
      channel: { include: { project: { select: { deletedAt: true } } } },
    },
  });
  if (!delivery) return;
  const { channel, event } = delivery;
  const { project } = channel;

  const cannotSend = project.deletedAt
    ? 'The project was deleted.'
    : !channel.enabled && event.type !== 'TEST'
      ? 'The channel is turned off.'
      : delivery.roundAttempts > MAX_ATTEMPTS
        ? 'Dreamer was interrupted while sending, too many times.'
        : null;

  const startedAt = Date.now();
  const result: SendResult = cannotSend
    ? { ok: false, responseStatus: null, responseBody: null, error: cannotSend, retryable: false, retryAfterMs: null }
    : await sendToChannel({
        channel,
        payload: event.payload as unknown as NotificationPayload,
        deliveryId,
      });

  const willRetry = !result.ok && result.retryable && retry && delivery.roundAttempts < MAX_ATTEMPTS;
  const delay = willRetry ? retryDelay(delivery.roundAttempts, result.retryAfterMs) : null;
  const recorded = await record(delivery, result, Date.now() - startedAt, delay);
  if (recorded && delay !== null) enqueueDelivery(deliveryId, delivery.attemptCount + 1, delay);

  if (!result.ok) {
    logger.warn('Notification delivery failed', {
      deliveryId,
      channelType: channel.type,
      attempt: delivery.roundAttempts,
      status: result.responseStatus,
      error: result.error,
      retryInMs: delay,
    });
  }
}
