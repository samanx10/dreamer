import crypto from 'node:crypto';

/**
 * Outbound webhook signing. The receiver recomputes HMAC-SHA256 over
 * `{timestamp}.{raw body}` with its signing secret and compares it to v1. The
 * timestamp is inside the signed text, so an old request can't be replayed
 * with a fresh time. Documented for users in
 * frontend/content/docs/notifications/README.md.
 */

export const SIGNATURE_HEADER = 'X-Dreamer-Signature';
export const DELIVERY_HEADER = 'X-Dreamer-Delivery';
export const EVENT_HEADER = 'X-Dreamer-Event';

export function generateSigningSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString('base64url')}`;
}

export function signBody(secret: string, body: string, timestampSeconds: number): string {
  const v1 = crypto.createHmac('sha256', secret).update(`${timestampSeconds}.${body}`).digest('hex');
  return `t=${timestampSeconds},v1=${v1}`;
}
