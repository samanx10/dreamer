import type { Request, Response } from 'express';
import { logger } from '../lib/logger';
import { verifyGithubSignature } from './github-webhook.service';
import { enqueueGithubWebhook } from './webhook.queue';
import { githubPushPayloadSchema } from './github-webhook.types';

/**
 * POST /api/webhooks/github — a plain classic repo webhook
 * (docs/architecture/local-engine-auth-and-networking.md Decision 3), added
 * by hand to each repo's webhook settings, sharing one operator-chosen secret
 * (GITHUB_WEBHOOK_SECRET). Mounted PUBLICLY in app.ts (no requireAuth:
 * GitHub, not a logged-in user, calls this) — signature verification is what
 * stands in for auth here, same role a JWT plays on every other route. When
 * ENABLE_PUSH_DEPLOY=true this is also the only route reachable through the
 * public nginx path (docs Decision 4).
 *
 * Always returns fast and 2xx once a delivery is verified, even for events
 * this handler ignores — 4xx/5xx on well-formed, correctly-signed deliveries
 * trains GitHub to mark the hook unhealthy and eventually stop delivering.
 * `push` is answered 202 as soon as it's verified, parsed and enqueued — the
 * project lookup, delivery claim and deploy happen in webhook.worker.ts, so
 * the response never races GitHub's 10-second delivery timeout.
 */
export async function githubWebhookHandler(req: Request, res: Response) {
  const rawBody = req.rawBody;
  if (!rawBody) {
    // Only reachable if app.ts's express.json() verify hook was removed —
    // signature verification needs the exact bytes GitHub signed.
    logger.error('GitHub webhook received with no raw body captured');
    return res.status(500).json({ error: 'Internal server error', code: 'WEBHOOK_RAW_BODY_MISSING' });
  }

  const signature = req.header('X-Hub-Signature-256');
  if (!verifyGithubSignature(rawBody, signature)) {
    // Deliberately vague — don't distinguish "no secret configured" from
    // "bad signature" from "tampered body" for an unauthenticated caller.
    logger.warn('GitHub webhook delivery failed signature verification');
    return res.status(401).json({ error: 'Signature verification failed', code: 'WEBHOOK_UNAUTHORIZED' });
  }

  const eventType = req.header('X-GitHub-Event');
  const deliveryId = req.header('X-GitHub-Delivery');

  switch (eventType) {
    case 'ping':
      return res.status(200).json({ pong: true });

    case 'push':
      return handlePush(req, res, deliveryId ?? undefined);

    default:
      // A classic repo webhook only needs push events (plus GitHub's own ping
      // on setup) — this is defensive, in case the operator's webhook config
      // subscribes to more.
      return res.status(200).json({ received: true, ignored: true, reason: `Unhandled event type "${eventType}"` });
  }
}

async function handlePush(req: Request, res: Response, deliveryId: string | undefined) {
  const parsed = githubPushPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    logger.warn('GitHub push payload failed validation', { deliveryId });
    return res.status(400).json({ error: 'Malformed push payload', code: 'WEBHOOK_BAD_PAYLOAD' });
  }

  try {
    await enqueueGithubWebhook({
      deliveryId,
      event: 'push',
      payload: parsed.data,
      receivedAt: new Date().toISOString(),
    });
  } catch (err) {
    // Queue (Redis) unreachable. Processing inline wouldn't help — creating
    // the deployment enqueues a build on the same Redis. A 5xx shows up as a
    // failed delivery in GitHub's UI, where it can be redelivered once Redis
    // is back (the delivery claim keeps that safe).
    logger.error('Failed to enqueue GitHub push delivery', { deliveryId, err });
    return res.status(503).json({ error: 'Webhook queue unavailable', code: 'WEBHOOK_ENQUEUE_FAILED' });
  }

  return res.status(202).json({ received: true, queued: true });
}
