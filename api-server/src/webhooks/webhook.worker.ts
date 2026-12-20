import { pathToFileURL } from 'node:url';
import { Worker, type Job } from 'bullmq';
import { createQueueConnection } from '../lib/queue';
import { logger, runWithContext } from '../lib/logger';
import { GITHUB_WEBHOOK_QUEUE_NAME, type GithubWebhookJob } from './webhook.queue';
import { processGithubWebhookJob } from './webhook.processor';

const CONCURRENCY = Number(process.env.WEBHOOK_WORKER_CONCURRENCY ?? 4);

/**
 * RUN_WEBHOOK_WORKER_IN_API (default true). Separate from
 * RUN_BUILD_WORKER_IN_API on purpose: docker-compose.yml and
 * docker-compose.local.yml set that one to false because their `build-worker`
 * service consumes build jobs, but that service runs build.worker.ts only —
 * it would never pick up webhook jobs.
 * Read here rather than in lib/env.ts to keep this change self-contained;
 * accepts the same spellings as zod's stringbool.
 */
export function shouldRunWebhookWorkerInApi(): boolean {
  const raw = process.env.RUN_WEBHOOK_WORKER_IN_API?.trim().toLowerCase();
  if (!raw) return true;
  return !['false', '0', 'no', 'off', 'n', 'disabled'].includes(raw);
}

/**
 * Consumes `github-webhook` jobs (see webhook.queue.ts). Same shape as
 * workers/build.worker.ts: a BullMQ Worker on its own queue connection,
 * per-job log correlation, and visibility-only 'failed'/'error'/'ready'
 * handlers. The work itself is processGithubWebhookJob.
 */
export function startWebhookWorker() {
  const worker = new Worker<GithubWebhookJob>(
    GITHUB_WEBHOOK_QUEUE_NAME,
    (job: Job<GithubWebhookJob>) =>
      runWithContext({ correlationId: job.data.deliveryId ?? String(job.id), source: 'webhook-worker' }, () =>
        processGithubWebhookJob(job.data)
      ),
    {
      connection: createQueueConnection(),
      concurrency: CONCURRENCY,
    }
  );

  worker.on('failed', (job, err) => {
    if (!job) return;
    const attempts = job.opts.attempts ?? 1;
    runWithContext({ correlationId: job.data.deliveryId ?? String(job.id), source: 'webhook-worker' }, () => {
      if (job.attemptsMade >= attempts) {
        logger.error('GitHub webhook job failed permanently — the user can redeploy by hand or redeliver from GitHub', {
          attempts,
          err,
        });
      } else {
        logger.warn('GitHub webhook job failed, will retry', { attempt: job.attemptsMade, attempts, err });
      }
    });
  });

  worker.on('error', (err) => {
    logger.error('Worker-level error', { source: 'webhook-worker', err });
  });

  worker.on('ready', () => {
    logger.info('Redis connection ready, webhook worker is consuming jobs', { source: 'webhook-worker' });
  });

  logger.info(`Starting up, connecting to "${GITHUB_WEBHOOK_QUEUE_NAME}"`, { source: 'webhook-worker', concurrency: CONCURRENCY });

  return worker;
}

// `tsx src/webhooks/webhook.worker.ts` runs it standalone, for setups that
// set RUN_WEBHOOK_WORKER_IN_API=false.
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const worker = startWebhookWorker();

  async function shutdown(signal: string) {
    logger.info(`Received ${signal}, closing gracefully`, { source: 'webhook-worker' });
    await worker.close();
    process.exit(0);
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
