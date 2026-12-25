import type { NotificationChannel } from '../generated/prisma/client';
import { decryptFromStorage } from '../lib/crypto';
import { discordMessage, slackMessage } from './messages';
import type { NotificationPayload } from './notification.types';
import { OutboundError, post } from './outbound-http';
import { DELIVERY_HEADER, EVENT_HEADER, SIGNATURE_HEADER, signBody } from './signature';

export interface SendResult {
  ok: boolean;
  responseStatus: number | null;
  responseBody: string | null;
  error: string | null;
  /** Meaningful when ok is false: whether another try could go differently. */
  retryable: boolean;
  /** The receiver asked to wait this long (429/503 Retry-After). */
  retryAfterMs: number | null;
}

export interface SendContext {
  channel: NotificationChannel;
  payload: NotificationPayload;
  deliveryId: string;
}

function failure(error: string, retryable: boolean): SendResult {
  return { ok: false, responseStatus: null, responseBody: null, error, retryable, retryAfterMs: null };
}

/**
 * 5xx, 408, 425 and 429 are about the moment and are retried. Any other
 * non-2xx (a deleted Slack webhook's 404, a rejected signature's 401, a
 * redirect) will answer the same next time: it fails now, and "Redeliver" is
 * there for when the cause is fixed.
 */
export function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 425 || status === 429;
}

async function sendHttp(target: string, body: object, headers: (raw: string) => Record<string, string>): Promise<SendResult> {
  const raw = JSON.stringify(body);
  const res = await post(target, raw, { 'Content-Type': 'application/json', ...headers(raw) });
  const ok = res.status >= 200 && res.status < 300;
  return {
    ok,
    responseStatus: res.status,
    responseBody: res.body || null,
    error: ok
      ? null
      : res.status >= 300 && res.status < 400
        ? `The server answered with a redirect (${res.status}). Redirects aren't followed: use the final URL.`
        : `The server answered ${res.status}.`,
    retryable: isRetryableStatus(res.status),
    retryAfterMs: res.retryAfterMs,
  };
}

/** One attempt. Never throws: whatever happened is in the result. */
export async function sendToChannel(ctx: SendContext): Promise<SendResult> {
  const { channel, payload } = ctx;
  try {
    if (!channel.targetEncrypted) return failure('This channel has no URL.', false);
    const target = decryptFromStorage(channel.targetEncrypted);

    if (channel.type === 'SLACK') return await sendHttp(target, slackMessage(payload), () => ({}));
    if (channel.type === 'DISCORD') return await sendHttp(target, discordMessage(payload), () => ({}));

    if (!channel.secretEncrypted) return failure('This webhook has no signing secret. Rotate it to create one.', false);
    const secret = decryptFromStorage(channel.secretEncrypted);
    return await sendHttp(target, payload, (raw) => ({
      [EVENT_HEADER]: payload.event,
      [DELIVERY_HEADER]: ctx.deliveryId,
      [SIGNATURE_HEADER]: signBody(secret, raw, Math.floor(Date.now() / 1000)),
    }));
  } catch (err) {
    if (err instanceof OutboundError) return failure(err.message, err.retryable);
    return failure('Something went wrong while sending.', true);
  }
}
