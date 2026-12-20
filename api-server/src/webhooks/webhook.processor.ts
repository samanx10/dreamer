import { logger } from '../lib/logger';
import { findProjectsForPush, handlePushEvent, type WebhookDeliveryOutcome } from './github-webhook.service';
import type { GithubWebhookJob } from './webhook.queue';

export interface GithubWebhookJobResult {
  projectCount: number;
  outcomes: (WebhookDeliveryOutcome & { projectId: string })[];
}

/**
 * The body of a `github-webhook` job: everything the push handler used to
 * do inside the HTTP request. Kept free of BullMQ so it can be tested (and
 * called) directly.
 *
 * Exactly-once claim: handlePushEvent still INSERTs the WebhookDelivery row
 * first, and @@unique([githubDeliveryId, projectId]) rejects a second claim
 * — so a BullMQ retry, a duplicate job or a GitHub redelivery of a project
 * that was already claimed is a logged no-op. The per-project Redis deploy
 * lock is untouched (it lives in handlePushEvent's decideOutcome).
 *
 * Every matching project is attempted even if one throws; if any did, the
 * job fails so BullMQ retries it. On the retry, projects that already
 * claimed the delivery skip as duplicates and only the failed ones run.
 */
export async function processGithubWebhookJob(job: GithubWebhookJob): Promise<GithubWebhookJobResult> {
  const { deliveryId, payload } = job;
  const projects = await findProjectsForPush(payload.repository.id);

  if (projects.length === 0) {
    logger.info('GitHub push ignored: no project linked to this repository', {
      deliveryId,
      repository: payload.repository.full_name,
    });
    return { projectCount: 0, outcomes: [] };
  }

  const settled = await Promise.allSettled(
    projects.map((project) => handlePushEvent(project, payload, { githubDeliveryId: deliveryId }))
  );

  const outcomes: GithubWebhookJobResult['outcomes'] = [];
  const failures: unknown[] = [];
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') outcomes.push({ projectId: projects[i].id, ...result.value });
    else failures.push(result.reason);
  });

  logger.info('GitHub push processed', { deliveryId, outcomes });

  if (failures.length > 0) {
    throw new AggregateError(failures, `GitHub push failed for ${failures.length} of ${projects.length} project(s)`);
  }

  return { projectCount: projects.length, outcomes };
}
