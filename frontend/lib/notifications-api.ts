import { apiFetch } from "./api-client";
import { ensureOk, parseJson } from "./dashboard-api";
import { runMutation, type MutationOptions } from "./mutation";

// Mirrors the public types in the API's src/notifications/notification.types.ts.

export type NotificationEventName = "deployment.succeeded" | "deployment.failed" | "test";
export type ChannelType = "SLACK" | "DISCORD" | "WEBHOOK";
export type DeliveryStatus = "PENDING" | "SENDING" | "DELIVERED" | "FAILED";

export interface AppNotification {
  id: string;
  event: NotificationEventName;
  project: { id: string; name: string };
  deployment: { id: string; slug: string; branch: string; commitMessage: string | null };
  /** One sentence on what went wrong; null for a success. */
  summary: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  notifications: AppNotification[];
  nextCursor: string | null;
  unreadCount: number;
}

export type MarkReadTarget = { ids: string[] } | { deploymentId: string } | { all: true };

export interface NotificationChannel {
  id: string;
  type: ChannelType;
  name: string;
  /** Masked URL. */
  target: string;
  enabled: boolean;
  notifyOnSuccess: boolean;
  notifyOnFailure: boolean;
  createdAt: string;
  lastDelivery: { status: DeliveryStatus; at: string } | null;
}

export interface DeliveryAttempt {
  number: number;
  ok: boolean;
  responseStatus: number | null;
  responseBody: string | null;
  error: string | null;
  durationMs: number;
  createdAt: string;
}

export interface NotificationDelivery {
  id: string;
  status: DeliveryStatus;
  event: NotificationEventName;
  channel: { id: string; name: string; type: ChannelType };
  deployment: { id: string; slug: string } | null;
  attemptCount: number;
  nextAttemptAt: string | null;
  createdAt: string;
  attempts: DeliveryAttempt[];
}

export interface CreateChannelInput {
  type: ChannelType;
  name: string;
  url?: string;
  notifyOnSuccess: boolean;
  notifyOnFailure: boolean;
}

export type UpdateChannelInput = Partial<Omit<CreateChannelInput, "type"> & { enabled: boolean }>;

const base = (projectId: string) => `/api/projects/${projectId}/notifications`;

function send(method: "POST" | "PATCH", body?: unknown): RequestInit {
  return body === undefined
    ? { method }
    : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

// The bell

export async function listNotifications(cursor?: string): Promise<NotificationPage> {
  return parseJson(await apiFetch(`/api/notifications${cursor ? `?cursor=${cursor}` : ""}`));
}

export async function markNotificationsRead(target: MarkReadTarget): Promise<{ unreadCount: number }> {
  return parseJson(await apiFetch("/api/notifications/read", send("POST", target)));
}

// Project channels

export async function listChannels(projectId: string): Promise<NotificationChannel[]> {
  const data = await parseJson<{ channels: NotificationChannel[] }>(await apiFetch(`${base(projectId)}/channels`));
  return data.channels;
}

/** `signingSecret` is only ever returned here and by rotateSecret. */
export function createChannel(
  projectId: string,
  input: CreateChannelInput,
  opts?: MutationOptions,
): Promise<{ channel: NotificationChannel; signingSecret: string | null }> {
  return runMutation({
    action: async () => parseJson(await apiFetch(`${base(projectId)}/channels`, send("POST", input))),
    success: (created: { channel: NotificationChannel; signingSecret: string | null }) => `Added ${created.channel.name}`,
    successDescription: "Send a test to check that it arrives.",
    error: "Couldn't add channel",
    ...opts,
  });
}

export function updateChannel(
  projectId: string,
  channelId: string,
  input: UpdateChannelInput,
  opts?: MutationOptions,
): Promise<NotificationChannel> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`${base(projectId)}/channels/${channelId}`, send("PATCH", input));
      return (await parseJson<{ channel: NotificationChannel }>(res)).channel;
    },
    success: (channel) => (input.enabled === undefined ? "Channel saved" : `${channel.name} is ${channel.enabled ? "on" : "paused"}`),
    error: "Couldn't save channel",
    ...opts,
  });
}

export function deleteChannel(projectId: string, channelId: string, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: async () => ensureOk(await apiFetch(`${base(projectId)}/channels/${channelId}`, { method: "DELETE" }), "The channel wasn't deleted. Try again."),
    success: "Channel deleted",
    error: "Couldn't delete channel",
    ...opts,
  });
}

export function rotateSecret(projectId: string, channelId: string, opts?: MutationOptions): Promise<string> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`${base(projectId)}/channels/${channelId}/rotate-secret`, send("POST"));
      return (await parseJson<{ signingSecret: string }>(res)).signingSecret;
    },
    success: null, // the dialog that shows the new secret says it
    error: "Couldn't rotate signing secret",
    ...opts,
  });
}

/** Resolves with the delivery either way; the page reports whether the test arrived. */
export function sendTest(projectId: string, channelId: string, opts?: MutationOptions): Promise<NotificationDelivery> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`${base(projectId)}/channels/${channelId}/test`, send("POST"));
      return (await parseJson<{ delivery: NotificationDelivery }>(res)).delivery;
    },
    success: null,
    error: "Couldn't send test",
    ...opts,
  });
}

export async function listDeliveries(
  projectId: string,
  filter: { channelId?: string; status?: "DELIVERED" | "FAILED" | "PENDING"; cursor?: string } = {},
): Promise<{ deliveries: NotificationDelivery[]; nextCursor: string | null }> {
  const query = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return parseJson(await apiFetch(`${base(projectId)}/deliveries?${query}`));
}

export function redeliver(projectId: string, deliveryId: string, opts?: MutationOptions): Promise<NotificationDelivery> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`${base(projectId)}/deliveries/${deliveryId}/redeliver`, send("POST"));
      return (await parseJson<{ delivery: NotificationDelivery }>(res)).delivery;
    },
    success: "Sending again",
    error: "Couldn't redeliver",
    ...opts,
  });
}
