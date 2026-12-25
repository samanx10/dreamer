import type { NotificationChannel, NotificationDelivery, NotificationDeliveryAttempt, NotificationEvent, Prisma } from '../generated/prisma/client';
import { audit, type AuditMeta } from '../lib/audit';
import { encryptForStorage } from '../lib/crypto';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { assertProjectOwnership } from '../projects/project.service';
import { processDelivery } from './delivery';
import { enqueueDelivery } from './notification.queue';
import type {
  CreateChannelInput,
  ListDeliveriesInput,
  NotificationPayload,
  PublicChannel,
  PublicDelivery,
  UpdateChannelInput,
} from './notification.types';
import { assertResolvesToAllowed, OutboundError, parseTarget } from './outbound-http';
import { eventName, testPayload } from './payload';
import { generateSigningSecret } from './signature';

/** A project's channels and their delivery log. The API behind the project's Notifications page. */

const MAX_CHANNELS = 20;
const ATTEMPTS_SHOWN = 20;

const SLACK_HOSTS = ['hooks.slack.com', 'hooks.slack-gov.com'];
const DISCORD_HOSTS = ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'];

/** Turns what the user typed into the URL we will call, or a 400 that says what's wrong with it. */
async function checkedTarget(type: NotificationChannel['type'], raw: string): Promise<URL> {
  try {
    const url = parseTarget(raw);
    if (type === 'SLACK') {
      if (!SLACK_HOSTS.includes(url.host) || !/^\/(services|workflows|triggers)\/./.test(url.pathname)) {
        throw new BadRequestError('Use an incoming webhook URL from Slack. It starts with https://hooks.slack.com/services/.', 'INVALID_CHANNEL_URL');
      }
    } else if (type === 'DISCORD') {
      if (!DISCORD_HOSTS.includes(url.host) || !/^\/api\/(v\d+\/)?webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname)) {
        throw new BadRequestError('Use a webhook URL from Discord. It starts with https://discord.com/api/webhooks/.', 'INVALID_CHANNEL_URL');
      }
    } else {
      await assertResolvesToAllowed(url);
    }
    return url;
  } catch (err) {
    if (err instanceof OutboundError) throw new BadRequestError(err.message, 'INVALID_CHANNEL_URL');
    throw err;
  }
}

/** Enough to recognise the URL, not enough to use it. */
export function maskTarget(url: URL): string {
  const rest = url.pathname + url.search;
  if (rest === '/') return url.host;
  return `${url.host}/…${rest.length > 12 ? rest.slice(-4) : ''}`;
}

type ChannelWithLast = NotificationChannel & { deliveries: Pick<NotificationDelivery, 'status' | 'updatedAt'>[] };

const LAST_DELIVERY = {
  deliveries: {
    where: { status: { in: ['DELIVERED', 'FAILED'] } },
    orderBy: { updatedAt: 'desc' },
    take: 1,
    select: { status: true, updatedAt: true },
  },
} satisfies Prisma.NotificationChannelInclude;

function toPublicChannel(channel: ChannelWithLast): PublicChannel {
  const last = channel.deliveries[0];
  return {
    id: channel.id,
    type: channel.type,
    name: channel.name,
    target: channel.targetHint ?? '',
    enabled: channel.enabled,
    notifyOnSuccess: channel.notifyOnSuccess,
    notifyOnFailure: channel.notifyOnFailure,
    createdAt: channel.createdAt,
    lastDelivery: last ? { status: last.status, at: last.updatedAt } : null,
  };
}

type DeliveryRow = NotificationDelivery & {
  event: NotificationEvent;
  channel: Pick<NotificationChannel, 'id' | 'name' | 'type'>;
  attempts: NotificationDeliveryAttempt[];
};

const DELIVERY_INCLUDE = {
  event: true,
  channel: { select: { id: true, name: true, type: true } },
  attempts: { orderBy: { number: 'desc' }, take: ATTEMPTS_SHOWN },
} satisfies Prisma.NotificationDeliveryInclude;

function toPublicDelivery(row: DeliveryRow): PublicDelivery {
  const deployment = (row.event.payload as unknown as NotificationPayload | null)?.deployment;
  return {
    id: row.id,
    status: row.status,
    event: eventName(row.event.type),
    channel: row.channel,
    deployment: deployment ? { id: deployment.id, slug: deployment.slug } : null,
    attemptCount: row.attemptCount,
    nextAttemptAt: row.nextAttemptAt,
    createdAt: row.createdAt,
    attempts: row.attempts.map(({ number, ok, responseStatus, responseBody, error, durationMs, createdAt }) => ({
      number,
      ok,
      responseStatus,
      responseBody,
      error,
      durationMs,
      createdAt,
    })),
  };
}

async function findChannel(projectId: string, channelId: string): Promise<ChannelWithLast> {
  const channel = await prisma.notificationChannel.findFirst({ where: { id: channelId, projectId }, include: LAST_DELIVERY });
  if (!channel) throw new NotFoundError('Channel not found', 'CHANNEL_NOT_FOUND');
  return channel;
}

export async function listChannels(projectId: string, userId: string): Promise<PublicChannel[]> {
  await assertProjectOwnership(projectId, userId);
  const channels = await prisma.notificationChannel.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, include: LAST_DELIVERY });
  return channels.map(toPublicChannel);
}

/** `signingSecret` is returned here and by rotateSecret, and never again. */
export async function createChannel(
  projectId: string,
  userId: string,
  input: CreateChannelInput,
  meta: AuditMeta
): Promise<{ channel: PublicChannel; signingSecret: string | null }> {
  await assertProjectOwnership(projectId, userId);
  if ((await prisma.notificationChannel.count({ where: { projectId } })) >= MAX_CHANNELS) {
    throw new ConflictError(`A project can have up to ${MAX_CHANNELS} channels. Delete one first.`, 'CHANNEL_LIMIT');
  }
  const url = await checkedTarget(input.type, input.url);
  const signingSecret = input.type === 'WEBHOOK' ? generateSigningSecret() : null;
  const channel = await prisma.notificationChannel.create({
    data: {
      projectId,
      type: input.type,
      name: input.name,
      targetEncrypted: encryptForStorage(url.href),
      targetHint: maskTarget(url),
      secretEncrypted: signingSecret && encryptForStorage(signingSecret),
      notifyOnSuccess: input.notifyOnSuccess,
      notifyOnFailure: input.notifyOnFailure,
    },
  });
  await audit(userId, 'notification_channel.create', meta, {
    resourceType: 'notification_channel',
    resourceId: channel.id,
    metadata: { projectId, type: channel.type, target: channel.targetHint },
  });
  return { channel: toPublicChannel({ ...channel, deliveries: [] }), signingSecret };
}

export async function updateChannel(
  projectId: string,
  channelId: string,
  userId: string,
  { url: rawUrl, ...fields }: UpdateChannelInput,
  meta: AuditMeta
): Promise<PublicChannel> {
  await assertProjectOwnership(projectId, userId);
  const existing = await findChannel(projectId, channelId);
  const url = rawUrl ? await checkedTarget(existing.type, rawUrl) : null;

  const channel = await prisma.notificationChannel.update({
    where: { id: channelId },
    data: { ...fields, ...(url ? { targetEncrypted: encryptForStorage(url.href), targetHint: maskTarget(url) } : {}) },
    include: LAST_DELIVERY,
  });
  await audit(userId, 'notification_channel.update', meta, {
    resourceType: 'notification_channel',
    resourceId: channelId,
    metadata: { projectId, ...fields, ...(url ? { target: channel.targetHint } : {}) },
  });
  return toPublicChannel(channel);
}

export async function deleteChannel(projectId: string, channelId: string, userId: string, meta: AuditMeta): Promise<void> {
  await assertProjectOwnership(projectId, userId);
  const channel = await findChannel(projectId, channelId);
  await prisma.notificationChannel.delete({ where: { id: channelId } });
  await audit(userId, 'notification_channel.delete', meta, {
    resourceType: 'notification_channel',
    resourceId: channelId,
    metadata: { projectId, type: channel.type, name: channel.name },
  });
}

/** The old secret stops working at once. Deliveries still retrying are signed with the new one. */
export async function rotateSecret(projectId: string, channelId: string, userId: string, meta: AuditMeta): Promise<{ signingSecret: string }> {
  await assertProjectOwnership(projectId, userId);
  const channel = await findChannel(projectId, channelId);
  if (channel.type !== 'WEBHOOK') throw new BadRequestError('Only webhooks have a signing secret.', 'NO_SIGNING_SECRET');
  const signingSecret = generateSigningSecret();
  await prisma.notificationChannel.update({ where: { id: channelId }, data: { secretEncrypted: encryptForStorage(signingSecret) } });
  await audit(userId, 'notification_channel.rotate_secret', meta, {
    resourceType: 'notification_channel',
    resourceId: channelId,
    metadata: { projectId },
  });
  return { signingSecret };
}

async function findDelivery(projectId: string, deliveryId: string): Promise<DeliveryRow> {
  const delivery = await prisma.notificationDelivery.findFirst({ where: { id: deliveryId, channel: { projectId } }, include: DELIVERY_INCLUDE });
  if (!delivery) throw new NotFoundError('Delivery not found', 'DELIVERY_NOT_FOUND');
  return delivery;
}

/** Sends one message right now, once, and returns what happened. Works on a channel that is turned off. */
export async function sendTest(projectId: string, channelId: string, userId: string): Promise<PublicDelivery> {
  const project = await assertProjectOwnership(projectId, userId);
  await findChannel(projectId, channelId);
  const deliveryId = await prisma.$transaction(async (tx) => {
    const event = await tx.notificationEvent.create({ data: { projectId, type: 'TEST', dispatchedAt: new Date() } });
    await tx.notificationEvent.update({ where: { id: event.id }, data: { payload: testPayload(event, project) as object } });
    const delivery = await tx.notificationDelivery.create({ data: { eventId: event.id, channelId, nextAttemptAt: new Date() } });
    return delivery.id;
  });
  await processDelivery(deliveryId, { retry: false });
  return toPublicDelivery(await findDelivery(projectId, deliveryId));
}

export async function listDeliveries(
  projectId: string,
  userId: string,
  { channelId, status, cursor, limit }: ListDeliveriesInput
): Promise<{ deliveries: PublicDelivery[]; nextCursor: string | null }> {
  await assertProjectOwnership(projectId, userId);
  const rows = await prisma.notificationDelivery.findMany({
    where: {
      channel: { projectId },
      ...(channelId ? { channelId } : {}),
      ...(status ? { status: status === 'PENDING' ? { in: ['PENDING', 'SENDING'] } : status } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: DELIVERY_INCLUDE,
  });
  const page = rows.slice(0, limit);
  return { deliveries: page.map(toPublicDelivery), nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
}

/** Starts a new round of attempts for a finished delivery: same delivery id, same content. */
export async function redeliver(projectId: string, deliveryId: string, userId: string, meta: AuditMeta): Promise<PublicDelivery> {
  await assertProjectOwnership(projectId, userId);
  const existing = await findDelivery(projectId, deliveryId);
  const { count } = await prisma.notificationDelivery.updateMany({
    where: { id: deliveryId, status: { in: ['DELIVERED', 'FAILED'] } },
    data: { status: 'PENDING', roundAttempts: 0, nextAttemptAt: new Date(), deliveredAt: null },
  });
  if (count === 0) throw new ConflictError('This delivery is still being sent.', 'DELIVERY_IN_PROGRESS');
  enqueueDelivery(deliveryId, existing.attemptCount + 1);
  await audit(userId, 'notification_delivery.redeliver', meta, {
    resourceType: 'notification_delivery',
    resourceId: deliveryId,
    metadata: { projectId, channelId: existing.channelId },
  });
  return toPublicDelivery(await findDelivery(projectId, deliveryId));
}
