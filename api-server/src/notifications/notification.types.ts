import { z } from 'zod';
import type { NotificationChannelType, NotificationDeliveryStatus } from '../generated/prisma/client';

export const CHANNEL_TYPES = ['SLACK', 'DISCORD', 'WEBHOOK'] as const satisfies readonly NotificationChannelType[];
export const DELIVERY_STATUSES = ['PENDING', 'SENDING', 'DELIVERED', 'FAILED'] as const satisfies readonly NotificationDeliveryStatus[];

/** What happened, as external messages name it. */
export type NotificationEventName = 'deployment.succeeded' | 'deployment.failed' | 'test';

/**
 * The content of a notification, frozen on the event at dispatch. It is the
 * exact JSON a webhook receives, and what Slack, Discord and the bell
 * are written from. Additive changes only: people's receivers parse it.
 */
export interface NotificationPayload {
  /** The event's id: the same for every channel, retry and redelivery. */
  id: string;
  event: NotificationEventName;
  createdAt: string;
  project: { id: string; name: string; slug: string; url: string };
  /** null for a test. */
  deployment: {
    id: string;
    slug: string;
    environment: string;
    triggeredBy: string;
    branch: string;
    commit: { hash: string; message: string | null; author: string | null } | null;
    /** The live URL. null when the deployment failed. */
    url: string | null;
    logsUrl: string;
    buildDurationMs: number | null;
    failure: { code: string | null; step: string | null; summary: string } | null;
  } | null;
}

const projectId = z.uuid();
const channelParams = z.object({ projectId, channelId: z.uuid() });
const name = z.string().trim().min(1, 'Enter a name').max(80);
const url = z.string().trim().min(1, 'Enter a URL').max(2048);

export const listChannelsSchema = z.object({ params: z.object({ projectId }) });

export const createChannelSchema = z.object({
  params: z.object({ projectId }),
  body: z.object({
    type: z.enum(CHANNEL_TYPES),
    name,
    url,
    notifyOnSuccess: z.boolean().default(true),
    notifyOnFailure: z.boolean().default(true),
  }),
});

export const updateChannelSchema = z.object({
  params: channelParams,
  body: z
    .object({
      name: name.optional(),
      url: url.optional(),
      enabled: z.boolean().optional(),
      notifyOnSuccess: z.boolean().optional(),
      notifyOnFailure: z.boolean().optional(),
    })
    .refine((body) => Object.values(body).some((v) => v !== undefined), 'Nothing to change'),
});

export const channelParamSchema = z.object({ params: channelParams });

export const listDeliveriesSchema = z.object({
  params: z.object({ projectId }),
  query: z.object({
    channelId: z.uuid().optional(),
    status: z.enum(['DELIVERED', 'FAILED', 'PENDING']).optional(),
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
});

export const deliveryParamSchema = z.object({ params: z.object({ projectId, deliveryId: z.uuid() }) });

export const listNotificationsSchema = z.object({
  query: z.object({ cursor: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }),
});

export const markReadSchema = z.object({
  body: z.union([
    z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) }),
    z.strictObject({ deploymentId: z.uuid() }),
    z.strictObject({ all: z.literal(true) }),
  ]),
});

export type CreateChannelInput = z.infer<typeof createChannelSchema>['body'];
export type UpdateChannelInput = z.infer<typeof updateChannelSchema>['body'];
export type ListDeliveriesInput = z.infer<typeof listDeliveriesSchema>['query'];
export type MarkReadInput = z.infer<typeof markReadSchema>['body'];

export interface PublicChannel {
  id: string;
  type: NotificationChannelType;
  name: string;
  /** Masked: the host and the last 4 characters. */
  target: string;
  enabled: boolean;
  notifyOnSuccess: boolean;
  notifyOnFailure: boolean;
  createdAt: Date;
  lastDelivery: { status: NotificationDeliveryStatus; at: Date } | null;
}

export interface PublicAttempt {
  number: number;
  ok: boolean;
  responseStatus: number | null;
  responseBody: string | null;
  error: string | null;
  durationMs: number;
  createdAt: Date;
}

export interface PublicDelivery {
  id: string;
  status: NotificationDeliveryStatus;
  event: NotificationEventName;
  channel: { id: string; name: string; type: NotificationChannelType };
  deployment: { id: string; slug: string } | null;
  attemptCount: number;
  nextAttemptAt: Date | null;
  createdAt: Date;
  /** Newest first. */
  attempts: PublicAttempt[];
}

export interface PublicNotification {
  id: string;
  event: NotificationEventName;
  project: { id: string; name: string };
  deployment: { id: string; slug: string; branch: string; commitMessage: string | null };
  /** One sentence on what went wrong; null for a success. */
  summary: string | null;
  readAt: Date | null;
  createdAt: Date;
}
