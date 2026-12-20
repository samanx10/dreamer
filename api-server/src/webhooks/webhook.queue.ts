import { Queue } from 'bullmq';
import { createQueueConnection } from '../lib/queue';
import type { GithubPushPayload } from './github-webhook.types';

export const GITHUB_WEBHOOK_QUEUE_NAME = 'github-webhook';

/**
 * One job per verified `push` delivery. The controller verifies the
 * signature, validates the payload, enqueues this and answers 202 — all the
 * DB work (project lookup, delivery claim, deploy lock, deployment create)
 * happens in webhook.worker.ts, well clear of GitHub's 10-second timeout.
 *
 * `payload` is the zod-parsed push payload, which already strips everything
 * except the fields the processor reads (no commits[], no compare URL), so
 * the job stays small.
 */
export interface GithubWebhookJob {
  deliveryId?: string;
  event: 'push';
  payload: GithubPushPayload;
  receivedAt: string;
}

let queue: Queue<GithubWebhookJob> | null = null;

/** Created lazily so importing the controller never opens a Redis connection by itself. */
export function getGithubWebhookQueue(): Queue<GithubWebhookJob> {
  if (!queue) {
    queue = new Queue<GithubWebhookJob>(GITHUB_WEBHOOK_QUEUE_NAME, {
      connection: createQueueConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: { count: 1_000 },
        removeOnFail: { count: 1_000 },
      },
    });
  }
  return queue;
}

export async function enqueueGithubWebhook(job: GithubWebhookJob): Promise<void> {
  await getGithubWebhookQueue().add(`${job.event}:${job.payload.repository.full_name}`, job, {
    // Retries are only safe because the processor's per-(delivery, project)
    // claim turns a repeat into a no-op. Without a delivery id there is
    // nothing to claim on, so such a job runs exactly once.
    //
    // No jobId on purpose: GitHub's manual "Redeliver" reuses the delivery
    // id, and a jobId equal to it would make BullMQ silently swallow a
    // redelivery of a job that previously FAILED. The DB claim is the
    // dedupe; duplicate jobs are cheap no-ops.
    attempts: job.deliveryId ? 3 : 1,
  });
}
