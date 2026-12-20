import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';
import { env } from '../lib/env';
import { createWebhookDeployment, hasActiveDeployment } from '../deployments/deployment.service';
import type { GithubPushPayload } from './github-webhook.types';
import type { Project } from '../generated/prisma/client';

const BRANCH_REF_PREFIX = 'refs/heads/';

/**
 * GitHub signs every delivery's exact request body as
 * `X-Hub-Signature-256: sha256=<hex hmac>`, using the secret shared between
 * the repo's webhook settings and this server's GITHUB_WEBHOOK_SECRET env var
 * (docs/architecture/local-engine-auth-and-networking.md Decision 3). If no
 * secret is configured at all, every delivery fails verification —
 * deliberately no "skip verification" fallback: an unset secret should mean
 * push-deploy doesn't work yet, not that it works unverified.
 *
 * timingSafeEqual over the raw digest bytes, not the two hex strings —
 * comparing hex strings char-by-char with naive === reopens the same timing
 * side-channel this exists to prevent.
 */
export function verifyGithubSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  if (!env.GITHUB_WEBHOOK_SECRET) return false;

  const expected = createHmac('sha256', env.GITHUB_WEBHOOK_SECRET).update(rawBody).digest();
  const provided = Buffer.from(signatureHeader.slice('sha256='.length), 'hex');

  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}

/**
 * `repository.id` is the lookup key, but nothing in the schema enforces it as
 * unique on Project — two projects can both point at the same repo. findMany
 * (not findFirst, which would silently leave one of them never
 * auto-deploying) means a shared repo deploys every project that imported it.
 */
export async function findProjectsForPush(repositoryId: number): Promise<Project[]> {
  return prisma.project.findMany({ where: { repositoryId, deletedAt: null } });
}

export interface WebhookDeliveryOutcome {
  deploymentTriggered: boolean;
  deploymentId?: string;
  skipReason?: string;
}

/**
 * The "should this push redeploy?" decision + side effects, once signature
 * verification has passed and a matching project has been found. Deliberately
 * narrow scope: production-branch pushes only — no preview deployments, no PR
 * handling.
 *
 * Idempotent per (X-GitHub-Delivery, project): the WebhookDelivery row is
 * written FIRST, as a claim, and @@unique([githubDeliveryId, projectId])
 * makes a second insert for the same pair fail with P2002. GitHub
 * redelivers on timeouts and lets users click "Redeliver" — without this,
 * every redelivery of an already-handled push built the same commit again.
 * The outcome is filled in on the claimed row afterwards. Trade-off: if
 * this process dies between the claim and the deploy, a redelivery of that
 * push is skipped too — the user can still redeploy by hand. A delivery
 * with no X-GitHub-Delivery header (never seen from GitHub itself) has
 * nothing to dedupe on and is always processed.
 */
export async function handlePushEvent(
  project: Project,
  payload: GithubPushPayload,
  meta: { githubDeliveryId?: string }
): Promise<WebhookDeliveryOutcome> {
  const branch = payload.ref.startsWith(BRANCH_REF_PREFIX) ? payload.ref.slice(BRANCH_REF_PREFIX.length) : payload.ref;

  let deliveryRowId: string;
  try {
    const claimed = await prisma.webhookDelivery.create({
      data: {
        projectId: project.id,
        githubDeliveryId: meta.githubDeliveryId,
        event: 'PUSH',
        branch,
        commitHash: payload.after,
        commitMessage: payload.head_commit?.message,
        deploymentTriggered: false,
        rawPayload: payload,
      },
      select: { id: true },
    });
    deliveryRowId = claimed.id;
  } catch (err) {
    if (isUniqueViolation(err)) {
      logger.info('Duplicate GitHub delivery ignored (already processed)', {
        githubDeliveryId: meta.githubDeliveryId,
        projectId: project.id,
      });
      return { deploymentTriggered: false, skipReason: 'Duplicate delivery (already processed)' };
    }
    throw err;
  }

  const outcome = await decideOutcome(project, payload, branch);

  await prisma.webhookDelivery.update({
    where: { id: deliveryRowId },
    data: {
      deploymentTriggered: outcome.deploymentTriggered,
      deploymentId: outcome.deploymentId,
      skipReason: outcome.skipReason,
    },
  });

  return outcome;
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

// Short-lived per-project lock around "is a build already active? -> create
// one". Without it, two pushes landing together (or two deliveries racing)
// can both see no active deployment and both create one. 30s comfortably
// covers the check + createWebhookDeployment (a few DB writes and one
// BullMQ add); after that, the QUEUED row itself makes hasActiveDeployment
// true, so the lock only has to bridge that gap.
const DEPLOY_LOCK_TTL_MS = 30_000;

function deployLockKey(projectId: string): string {
  return `webhook:deploy-lock:${projectId}`;
}

async function decideOutcome(project: Project, payload: GithubPushPayload, branch: string): Promise<WebhookDeliveryOutcome> {
  if (payload.deleted) {
    return { deploymentTriggered: false, skipReason: 'Push was a branch deletion' };
  }

  if (!project.autoDeployEnabled) {
    return { deploymentTriggered: false, skipReason: 'Auto-deploy is disabled for this project' };
  }

  if (branch !== project.defaultBranch) {
    // Deliberately not a preview-deployment path — out of scope. A push to
    // any other branch is logged (so "why didn't my push deploy" is
    // answerable from the WebhookDelivery table) and otherwise ignored.
    return {
      deploymentTriggered: false,
      skipReason: `Branch "${branch}" is not the production branch ("${project.defaultBranch}")`,
    };
  }

  // SET NX: only one caller per project gets past this line at a time. If
  // Redis itself is unreachable, fall through without the lock — the
  // delivery-id claim above still stops redeliveries, and the rest of
  // createDeploymentInternal needs Redis (BullMQ) anyway.
  let lockAcquired = false;
  try {
    lockAcquired = (await redis.set(deployLockKey(project.id), '1', 'PX', DEPLOY_LOCK_TTL_MS, 'NX')) === 'OK';
    if (!lockAcquired) {
      return { deploymentTriggered: false, skipReason: 'A deployment for this project is already being started' };
    }
  } catch (err) {
    logger.error('Webhook deploy lock unavailable — continuing without it', { projectId: project.id, err });
  }

  try {
    return await createDeploymentUnlessActive(project, payload, branch);
  } finally {
    if (lockAcquired) {
      await redis.del(deployLockKey(project.id)).catch((err) => {
        logger.error('Failed to release webhook deploy lock (expires on its own)', { projectId: project.id, err });
      });
    }
  }
}

async function createDeploymentUnlessActive(
  project: Project,
  payload: GithubPushPayload,
  branch: string
): Promise<WebhookDeliveryOutcome> {
  if (await hasActiveDeployment(project.id)) {
    return { deploymentTriggered: false, skipReason: 'A deployment for this project is already in progress' };
  }

  try {
    const deployment = await createWebhookDeployment(
      project.id,
      project.userId,
      { branch, commitHash: payload.after },
      { userAgent: 'GitHub-Webhook' }
    );
    return { deploymentTriggered: true, deploymentId: deployment.id };
  } catch (err) {
    // Never let a failure to ENQUEUE the build make this handler throw —
    // GitHub interprets non-2xx as "redeliver," and retried redeliveries
    // wouldn't fix an underlying problem. Log it, record it on the delivery
    // row, and let the user retry manually instead.
    logger.error('Webhook-triggered deployment failed to enqueue', { projectId: project.id, err });
    return {
      deploymentTriggered: false,
      skipReason: `Failed to start deployment: ${err instanceof Error ? err.message : 'unknown error'}`,
    };
  }
}
