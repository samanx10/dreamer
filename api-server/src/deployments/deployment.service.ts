import { randomUUID } from 'node:crypto';
import { generateSlug } from 'random-word-slugs';
import { prisma } from '../lib/prisma';
import { audit, type AuditMeta } from '../lib/audit';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { decryptFromColumn, encryptForColumn } from '../lib/crypto';
import { getSingleOperatorGitAccessToken } from '../lib/git-credentials';
import { deleteS3Prefix } from '../lib/s3-client';
import { assertProjectOwnership } from '../projects/project.service'; // concrete file, not the barrel
import { deploymentEngine, isPerDeploymentImage, type EngineDynamicHandle } from './deployment-engine';
import { buildQueue } from '../lib/queue';
import { logger } from '../lib/logger';
import { invalidateRouteCache } from '../lib/route-cache';
import { isValidBranchName } from '../lib/git-refs';
import { ensureConsumerRunning, ensureConsumerStopped } from '../realtime/consumer-lifecycle';
import { announceDeploymentChange } from '../realtime/deployment-events';
import { EVENT_FROM, claimTransition, type ClaimMeta, type Tx } from './deployment-state';
import { deploymentLogBuffer, flushDeploymentLogs, type BufferedLogLine } from './log-buffer';
import { deploymentOutputPrefix, isLegacyOutputPrefix, isPerDeploymentKey, legacyOutputPrefix } from './output-layout';
import { BACKGROUND_SWITCH_LOCK, USER_SWITCH_LOCK, switchLockKey, withRedisLock } from './project-lock';
import type {
  CreateDeploymentInput,
  DeploymentDetail,
  PublicDeployment,
  PublicLogLine,
  RollbackMode,
} from './deployment.types';
import type { DeploymentImageReadyEvent } from '../realtime/realtime.types';
import type { Deployment, DeploymentLog, DeploymentStatus, EnvironmentTarget, Prisma, Project } from '../generated/prisma/client';

export { claimTransition, isInvalidTransitionError } from './deployment-state';
export { flushDeploymentLogs, flushAllDeploymentLogs } from './log-buffer';

const SLUG_MAX_ATTEMPTS = 5;

/** Statuses where a build is still in flight — used by the frontend to decide whether to open a socket at all. */
export const ACTIVE_STATUSES: DeploymentStatus[] = ['QUEUED', 'LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING'];
export const TERMINAL_STATUSES: DeploymentStatus[] = ['RUNNING', 'READY', 'STOPPED', 'FAILED', 'CANCELLED'];

/**
 * Distinct from TERMINAL_STATUSES on purpose — that one answers "will any
 * more realtime events ever arrive" (RUNNING counts as terminal there);
 * this one answers "can the Stop button still do anything" — and RUNNING
 * very much can: it's the live site.
 */
export const NON_STOPPABLE_STATUSES: DeploymentStatus[] = ['STOPPED', 'FAILED', 'CANCELLED'];

/**
 * Rollback targets must have finished. RUNNING (current) and READY
 * deployments with their output still present switch without a rebuild;
 * the rest (STOPPED, or an output retention deleted) are rebuilt from their
 * commit.
 */
const ROLLBACK_TARGET_STATUSES: DeploymentStatus[] = ['RUNNING', 'READY', 'STOPPED'];

/** Statuses after which no more log lines will arrive for a build — flush the log buffer. */
const LOG_FLUSH_STATUSES: DeploymentStatus[] = ['RUNNING', 'STOPPED', 'FAILED', 'CANCELLED'];

/** The one app container a DYNAMIC project runs under (see deployment-engine.ts). */
function appContainerNameFor(projectSlug: string): string {
  return `dreamer-app-${projectSlug}`;
}

/**
 * Can promote/rollback switch to this deployment without a rebuild?
 * STATIC: its own MinIO folder still exists — a pointer switch. DYNAMIC: its
 * own image (`dreamer-app-{slug}:{deploymentId}`) still exists — a "fast
 * restore": the project's app container is swapped to that image (boot +
 * health check, seconds), no rebuild. A DYNAMIC row built before
 * per-deployment image tags has no image of its own left: rebuild-only.
 */
function hasInstantOutput(deployment: Deployment): boolean {
  if (deployment.outputDeletedAt) return false;
  if (deployment.environment !== 'PRODUCTION') return false;
  if (deployment.type === 'DYNAMIC' && !isPerDeploymentImage(deployment)) return false;
  return deployment.status === 'READY' || deployment.status === 'RUNNING';
}

function toPublicDeployment(deployment: Deployment): PublicDeployment {
  return {
    id: deployment.id,
    projectId: deployment.projectId,
    slug: deployment.slug,
    status: deployment.status,
    type: deployment.type,
    framework: deployment.framework,
    environment: deployment.environment,
    branch: deployment.branch,
    commitHash: deployment.commitHash,
    commitMessage: deployment.commitMessage,
    commitAuthor: deployment.commitAuthor,
    deployedById: deployment.deployedById,
    url: deployment.url,
    errorMessage: deployment.errorMessage,
    errorCode: deployment.errorCode,
    errorStep: deployment.errorStep,
    buildDurationMs: deployment.buildDurationMs,
    uploadedFileCount: deployment.uploadedFileCount,
    imageSizeBytes: deployment.imageSizeBytes,
    triggeredBy: deployment.triggeredBy,
    queuedAt: deployment.queuedAt,
    buildStartedAt: deployment.buildStartedAt,
    buildFinishedAt: deployment.buildFinishedAt,
    deployedAt: deployment.deployedAt,
    stoppedAt: deployment.stoppedAt,
    createdAt: deployment.createdAt,
    isPinned: deployment.isPinned ?? false,
    outputDeletedAt: deployment.outputDeletedAt ?? null,
    promotedAt: deployment.promotedAt ?? null,
    instantRollbackAvailable: hasInstantOutput(deployment),
  };
}

function toPublicLogLine(log: DeploymentLog): PublicLogLine {
  return {
    id: log.id.toString(), // bigint -> string
    level: log.level,
    message: log.message,
    sequence: log.sequence,
    source: log.source,
    timestamp: log.timestamp,
  };
}

/**
 * Per-deployment internal label only — project.slug drives the output
 * prefix and the live subdomain. Still unique, purely so logs/history stay
 * readable ("deployment fuzzy-cat-42 failed").
 */
async function generateUniqueDeploymentSlug(): Promise<string> {
  for (let attempt = 0; attempt < SLUG_MAX_ATTEMPTS; attempt++) {
    const candidate = generateSlug();
    const existing = await prisma.deployment.findUnique({ where: { slug: candidate } });
    if (!existing) return candidate;
  }
  throw new ConflictError(
    'Could not generate a unique deployment slug — please try again',
    'SLUG_GENERATION_FAILED'
  );
}

export async function assertDeploymentOwnership(deploymentId: string, userId: string) {
  const deployment = await prisma.deployment.findFirst({
    where: { id: deploymentId, project: { userId, deletedAt: null } },
    include: { stateTransitions: { orderBy: { createdAt: 'asc' } } },
  });
  if (!deployment) throw new NotFoundError('Deployment not found', 'DEPLOYMENT_NOT_FOUND');
  return deployment;
}

/**
 * Fetches every EnvVariable scoped to `environment` and decrypts each one —
 * the one place outside env-variables.service.ts that ever decrypts a real
 * secret value, because the build needs the plaintext. Never user-triggered,
 * never returns a value to any client: it goes straight into the build
 * container's environment (deployment-engine.ts) and nowhere else.
 * RESERVED_ENV_KEY_PREFIXES (env-variables.types.ts) rejects colliding keys
 * at create time, so these are safe to merge into the same env array as the
 * platform's own MinIO, GIT, and build-config vars.
 */
async function resolveProjectEnvVarsForEnvironment(
  projectId: string,
  environment: EnvironmentTarget
): Promise<Array<{ name: string; value: string }>> {
  const envVars = await prisma.envVariable.findMany({
    where: { projectId, environments: { has: environment } },
  });

  return envVars.map((envVar) => ({
    name: envVar.key,
    value: decryptFromColumn({ value: envVar.value, iv: envVar.iv }),
  }));
}

/**
 * The env a deployment was built with, from its DeploymentEnvSnapshot rows.
 * null when the deployment has no snapshot — rows created before snapshots
 * were written, or a deployment whose project had no env vars at all (the
 * two are indistinguishable; callers fall back to the project's current
 * env, which for the second case is what they'd get anyway unless env vars
 * were added since).
 */
export async function readEnvSnapshot(deploymentId: string): Promise<Array<{ name: string; value: string }> | null> {
  const rows = await prisma.deploymentEnvSnapshot.findMany({ where: { deploymentId } });
  if (rows.length === 0) return null;
  return rows.map((row) => ({ name: row.key, value: decryptFromColumn({ value: row.value, iv: row.iv }) }));
}

/** Encrypted DeploymentEnvSnapshot rows for `vars` (fresh IV per value, same scheme as EnvVariable). */
export function envSnapshotRows(deploymentId: string, vars: Array<{ name: string; value: string }>) {
  return vars.map((v) => {
    const encrypted = encryptForColumn(v.value);
    return { deploymentId, key: v.name, value: encrypted.value, iv: encrypted.iv };
  });
}

async function resolveEnvVarsForDeployment(
  deployment: Pick<Deployment, 'id' | 'projectId' | 'environment'>
): Promise<Array<{ name: string; value: string }>> {
  return (await readEnvSnapshot(deployment.id)) ?? resolveProjectEnvVarsForEnvironment(deployment.projectId, deployment.environment);
}

/**
 * Shared body of "create a Deployment row and launch it" — manual deploys,
 * webhooks and rebuild rollbacks all come through here, so the
 * transaction/audit/build-launch logic exists exactly once.
 */
interface CreateDeploymentOptions {
  branch?: string;
  /** Set by rollbacks and webhooks: build exactly this commit. */
  commitHash?: string;
  triggeredBy: string; // 'manual' | 'api' | 'rollback' | 'webhook'
  /** Rebuild rollback: build with this deployment's env snapshot instead of the project's current env vars. */
  envFromDeploymentId?: string;
}

async function createDeploymentInternal(
  projectId: string,
  userId: string,
  opts: CreateDeploymentOptions,
  meta: AuditMeta
): Promise<PublicDeployment> {
  const project = await assertProjectOwnership(projectId, userId);

  // SECURITY — no credential ever travels in the job payload: BullMQ job
  // data is persisted verbatim into Redis (see lib/queue.ts). This just
  // fails fast, with a clear error, if a private-repo deploy is requested
  // with no PAT configured — build.worker.ts decrypts the PAT itself right
  // before the docker run call that needs it.
  if (project.isPrivate) {
    const gitAccessToken = await getSingleOperatorGitAccessToken();
    if (!gitAccessToken) {
      throw new BadRequestError(
        'Set a git Personal Access Token in Settings before deploying a private repository',
        'GIT_TOKEN_NOT_CONFIGURED'
      );
    }
  }

  const branch = opts.branch ?? project.defaultBranch;

  // Outputs are per deployment, so a preview build could no longer
  // overwrite production's files. It would still repoint
  // project.activeDeploymentId when it goes RUNNING (and, for DYNAMIC,
  // replace the project's one app container) — previews need their own
  // hostnames and must not touch the live pointer. Until then, keep
  // refusing them. Covers manual deploys, rebuild rollbacks and webhooks.
  if (branch !== project.defaultBranch) {
    throw new ConflictError(
      'Deploying a non-default branch would replace production. Preview deployments are coming; change the default branch in settings to deploy it.',
      'PREVIEW_DEPLOYMENTS_UNSUPPORTED'
    );
  }

  // Request bodies are already checked by branchNameSchema; this also covers
  // a defaultBranch stored before that validation existed and the webhook's
  // payload.after, since both end up as git arguments in build-engine.
  if (!isValidBranchName(branch)) {
    throw new BadRequestError(`"${branch}" is not a valid git branch name`, 'INVALID_BRANCH');
  }
  if (opts.commitHash !== undefined && !/^[0-9a-f]{7,40}$/.test(opts.commitHash)) {
    throw new BadRequestError('Invalid commit hash', 'INVALID_COMMIT_HASH');
  }

  const slug = await generateUniqueDeploymentSlug();
  const environment: 'PRODUCTION' | 'PREVIEW' = branch === project.defaultBranch ? 'PRODUCTION' : 'PREVIEW';

  // Resolved once per deploy, here rather than inside deployment-engine.ts,
  // so DockerDeploymentEngine keeps no direct Prisma/crypto dependency. A
  // rebuild rollback reuses the env the target was built with, so it
  // reproduces that build rather than today's config.
  const userEnvVars = opts.envFromDeploymentId
    ? ((await readEnvSnapshot(opts.envFromDeploymentId)) ?? (await resolveProjectEnvVarsForEnvironment(projectId, environment)))
    : await resolveProjectEnvVarsForEnvironment(projectId, environment);
  // Chosen up front so the immutable output folder is known at create time;
  // build-engine uploads to exactly this path (OUTPUT_PREFIX).
  const deploymentId = randomUUID();
  const outputPrefix = deploymentOutputPrefix(project.slug, deploymentId);
  const deployment = await prisma.$transaction(async (tx) => {
    const created = await tx.deployment.create({
      data: {
        id: deploymentId,
        projectId,
        slug,
        branch,
        environment,
        deployedById: userId,
        triggeredBy: opts.triggeredBy,
        status: 'QUEUED',
        outputPrefix,
        commitHash: opts.commitHash,
        // Copied off the project's own detection result (set once, at
        // project-creation time) rather than re-detected on every deploy —
        // a redeploy doesn't re-fetch package.json just to label itself.
        type: project.detectedDeploymentType,
        framework: project.detectedFramework,
      },
    });

    await tx.deploymentStateTransition.create({
      data: {
        deploymentId: created.id,
        fromStatus: null,
        toStatus: 'QUEUED',
        reason: opts.triggeredBy === 'rollback' ? 'Rollback deployment created' : 'Deployment created',
        triggeredBy: 'api',
      },
    });

    // What this deployment is built with, encrypted like EnvVariable. A
    // later rebuild rollback or fast restore reads this back (readEnvSnapshot).
    if (userEnvVars.length > 0) {
      await tx.deploymentEnvSnapshot.createMany({ data: envSnapshotRows(created.id, userEnvVars) });
    }

    return created;
  });

  // However it was started (a push, another tab), the owner's open pages pick it up.
  announceDeploymentChange(deployment);

  await audit(userId, 'deployment.create', meta, { resourceType: 'deployment', resourceId: deployment.id });

  // Starts log-relay.ts's Redis Stream consumer immediately (primary
  // trigger); the periodic reconcileLogRelayActivity() sweep below is the
  // safety net — see consumer-lifecycle.ts.
  ensureConsumerRunning();

  try {
    // Enqueue only — the actual launch happens in src/workers/build.worker.ts.
    // jobId: deployment.id makes a duplicate enqueue for the same deployment
    // (e.g. a caller retrying a timed-out request) a no-op rather than a
    // second build container.
    await buildQueue.add(
      'launch-build',
      {
        deploymentId: deployment.id,
        projectSlug: project.slug,
        projectId,
        // Worker decrypts the PAT itself using isPrivate alone — no secret
        // travels through the job payload (see SECURITY above).
        isPrivate: project.isPrivate,
        repoUrl: project.repoUrl,
        branch,
        commitHash: opts.commitHash,
        // Build config read straight off the already-fetched project row.
        // null on any field is legitimate — deployment-engine.ts forwards it
        // through as '' and build-engine falls back to its own default.
        rootDirectory: project.rootDirectory,
        installCommand: project.installCommand,
        buildCommand: project.buildCommand,
        outputDirectory: project.outputDirectory,
        userEnvVars,
        // Decides which branch of build-engine's script.js runs — see
        // BuildJob.deploymentType in deployment-engine.ts.
        deploymentType: project.detectedDeploymentType,
        framework: project.detectedFramework,
        outputPrefix,
      },
      { jobId: deployment.id }
    );

    return toPublicDeployment(deployment);
  } catch (err) {
    // Only reachable if Redis itself is unavailable — nothing will ever pick
    // this job up, so fail the deployment immediately rather than leaving it
    // stuck at QUEUED forever.
    const failed = await transitionDeploymentStatus(deployment.id, 'FAILED', {
      reason: 'Failed to enqueue build job',
      errorCode: 'QUEUE_ENQUEUE_FAILED',
      errorMessage: err instanceof Error ? err.message : 'Unknown queue error',
      triggeredBy: 'api',
    });
    return toPublicDeployment(failed ?? deployment);
  }
}

// Recovery for "queued but never consumed": the row is written QUEUED before
// buildQueue.add runs, so an enqueue that never reaches Redis (blip between
// DB write and add, restart mid-request) strands it with no job to pick it
// up — indistinguishable from legitimately waiting behind other jobs, hence
// an age-based sweep rather than a timeout: any row that DOES have a BullMQ
// entry is left alone no matter how old. STALE_QUEUE_GRACE_MS gives a normal
// in-flight enqueue room to complete first.
const STALE_QUEUE_GRACE_MS = 2 * 60 * 1000; // 2 minutes

export async function reconcileOrphanedQueuedDeployments(): Promise<void> {
  const staleQueued = await prisma.deployment.findMany({
    where: { status: 'QUEUED', createdAt: { lt: new Date(Date.now() - STALE_QUEUE_GRACE_MS) } },
    include: { project: true },
  });

  if (staleQueued.length === 0) return;

  for (const deployment of staleQueued) {
    try {
      const existingJob = await buildQueue.getJob(deployment.id);
      if (existingJob) continue; // genuinely just waiting its turn — leave it alone

      const project = deployment.project;
      if (!project || project.deletedAt) {
        // Project was deleted after this deployment was queued — nothing
        // sane to re-launch; leave the row as-is for the audit trail.
        continue;
      }

      logger.warn('Re-enqueuing a QUEUED deployment with no corresponding job in the build queue', {
        deploymentId: deployment.id,
        projectId: project.id,
        queuedForMs: Date.now() - deployment.createdAt.getTime(),
      });

      // The env this deployment was created with (its snapshot), not
      // whatever the project's env vars are now.
      const userEnvVars = await resolveEnvVarsForDeployment(deployment);

      await buildQueue.add(
        'launch-build',
        {
          deploymentId: deployment.id,
          projectSlug: project.slug,
          projectId: project.id,
          isPrivate: project.isPrivate,
          repoUrl: project.repoUrl,
          branch: deployment.branch ?? project.defaultBranch,
          commitHash: deployment.commitHash ?? undefined,
          rootDirectory: project.rootDirectory,
          installCommand: project.installCommand,
          buildCommand: project.buildCommand,
          outputDirectory: project.outputDirectory,
          userEnvVars,
          deploymentType: project.detectedDeploymentType,
          framework: project.detectedFramework,
          outputPrefix: deployment.outputPrefix,
        },
        { jobId: deployment.id }
      );
    } catch (err) {
      // Never let one bad row stop the rest of the sweep, and never let this
      // background job crash the process it's running in.
      logger.error('Failed to re-enqueue an orphaned QUEUED deployment', { deploymentId: deployment.id, err });
    }
  }
}

// Every status a deployment can be in WHILE log-relay.ts's stream consumer
// should be actively polling. Terminal statuses are the complement: nothing
// further will ever arrive on the stream past them. SLEEPING/WAKING included
// defensively — nothing sets them today, but including them costs nothing
// and avoids silently breaking the day scale-to-zero lands.
const LOG_RELAY_ACTIVE_STATUSES: DeploymentStatus[] = [
  'QUEUED', 'LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING', 'SLEEPING', 'WAKING',
];

/**
 * Safety net for consumer-lifecycle.ts's start/stop gating — deliberately
 * reads Postgres, never Redis, to decide. Two cheap, idempotent jobs: (1)
 * catch a restart while some OTHER deployment is still mid-flight (the
 * instant-start in ensureConsumerRunning() only fires in the request that
 * CREATES a deployment); (2) eventually stop polling once nothing is active
 * anywhere.
 */
export async function reconcileLogRelayActivity(): Promise<void> {
  const activeCount = await prisma.deployment.count({ where: { status: { in: LOG_RELAY_ACTIVE_STATUSES } } });
  if (activeCount > 0) {
    ensureConsumerRunning();
  } else {
    ensureConsumerStopped();
  }
}

export async function createDeployment(
  projectId: string,
  userId: string,
  input: CreateDeploymentInput,
  meta: AuditMeta,
  /** 'api' when an API token (the CLI, CI) asked for it. */
  triggeredBy: 'manual' | 'api' = 'manual'
): Promise<PublicDeployment> {
  return createDeploymentInternal(projectId, userId, { branch: input.branch, triggeredBy }, meta);
}

/**
 * Called exclusively from webhooks/github-webhook.service.ts once a push has
 * passed every skip check (autoDeployEnabled, branch match, no build already
 * in flight — see ACTIVE_STATUSES above). `ownerId` is always the PROJECT
 * OWNER's id, resolved from the project row — there's no logged-in user on a
 * webhook delivery. commitHash (always payload.after) pins the build to the
 * EXACT pushed commit, never a re-fetched branch HEAD that could have moved
 * by build time.
 */
export async function createWebhookDeployment(
  projectId: string,
  ownerId: string,
  input: { branch: string; commitHash: string },
  meta: AuditMeta
): Promise<PublicDeployment> {
  return createDeploymentInternal(
    projectId,
    ownerId,
    { branch: input.branch, commitHash: input.commitHash, triggeredBy: 'webhook' },
    meta
  );
}

/**
 * Used by webhooks/github-webhook.service.ts's "already building" skip
 * check — a second push landing while the first push's build is still in
 * flight is logged and dropped, not queued on top of it: both builds would
 * race to write the same project-scoped output prefix / app container.
 */
export async function hasActiveDeployment(projectId: string): Promise<boolean> {
  const active = await prisma.deployment.findFirst({
    where: { projectId, status: { in: ACTIVE_STATUSES } },
    select: { id: true },
  });
  return active !== null;
}

// ---------------------------------------------------------------------------
// The live pointer: project.activeDeploymentId, the RUNNING row and (DYNAMIC)
// the image the project's app container runs always name the same deployment.
// ---------------------------------------------------------------------------

/**
 * Inside a transaction: point the project at `row` (compare-and-set on
 * activeDeploymentId, retried if another switch committed in between) and
 * move the previous current deployment RUNNING -> READY.
 */
async function pointProjectAt(tx: Tx, row: Deployment): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const project = await tx.project.findUnique({ where: { id: row.projectId }, select: { activeDeploymentId: true } });
    if (!project) return;
    const previousId = project.activeDeploymentId;

    const { count } = await tx.project.updateMany({
      where: { id: row.projectId, activeDeploymentId: previousId },
      data: { activeDeploymentId: row.id, lastDeployedAt: new Date() },
    });
    if (count === 0) continue;

    if (previousId && previousId !== row.id) await demoteToReady(tx, previousId, row.id);
    return;
  }
  throw new Error(`Could not repoint project ${row.projectId} at deployment ${row.id}: concurrent updates`);
}

async function demoteToReady(tx: Tx, previousId: string, replacedById: string): Promise<void> {
  const previous = await tx.deployment.findUnique({ where: { id: previousId } });
  if (!previous || previous.status !== 'RUNNING') return;
  // A DYNAMIC row built before per-deployment image tags ran the shared
  // `dreamer-app:{slug}` image, which a later build overwrote — nothing left
  // to switch back to. A per-deployment image is kept (retention deletes it).
  const outputGone = previous.type === 'DYNAMIC' && !isPerDeploymentImage(previous);
  await claimTransition(previousId, ['RUNNING'], 'READY', outputGone ? { outputDeletedAt: new Date() } : {}, {
    tx,
    reason: `Replaced by deployment ${replacedById}`,
    triggeredBy: 'api',
  });
}

/** RUNNING claim + repoint + demotion, in one transaction; then cache invalidation. */
async function goLive(
  deploymentId: string,
  fromStatuses: DeploymentStatus[],
  data: Prisma.DeploymentUpdateManyMutationInput,
  meta: Omit<ClaimMeta, 'onClaimed' | 'tx'>
): Promise<Deployment | null> {
  const live = await claimTransition(deploymentId, fromStatuses, 'RUNNING', data, {
    ...meta,
    onClaimed: (tx, row) => pointProjectAt(tx, row),
  });
  if (live) await invalidateProjectRoutes(live.projectId);
  return live;
}

async function invalidateProjectRoutes(projectId: string): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true } });
  if (project) await invalidateRouteCache(project.slug, projectId); // swallows its own errors
}

/** The container fields a DYNAMIC row stores once its image is the one the project's app container runs. */
function containerFields(handle: EngineDynamicHandle): Prisma.DeploymentUpdateManyMutationInput {
  return { appContainerId: handle.appContainerId, appContainerName: handle.appContainerName, appUrl: handle.appUrl };
}

/**
 * Starts `row`'s own image as the project's app container, with the env it
 * was built with (its snapshot). Staged + health-checked: the container that
 * was serving keeps serving until the new one answers (deployDynamicApp).
 */
async function startDeploymentImage(
  row: Deployment,
  projectSlug: string,
  opts: { shouldAbort?: () => Promise<boolean> } = {}
): Promise<EngineDynamicHandle | null> {
  const userEnvVars = await resolveEnvVarsForDeployment(row);
  return deploymentEngine.deployDynamicApp(
    { deploymentId: row.id, projectSlug, imageUri: row.imageUri!, userEnvVars },
    opts
  );
}

/**
 * Best effort, after a container swap whose database claim then lost: put
 * the previous current deployment's image back in the project's app
 * container (or take the container down when nothing was current), so the
 * container and project.activeDeploymentId agree again.
 */
async function restoreLiveContainer(previousId: string | null, projectSlug: string): Promise<void> {
  try {
    const previous = previousId ? await prisma.deployment.findUnique({ where: { id: previousId } }) : null;
    if (!previous) {
      await deploymentEngine.stopDynamicApp(appContainerNameFor(projectSlug));
      return;
    }
    if (previous.type !== 'DYNAMIC' || !isPerDeploymentImage(previous) || !(await deploymentEngine.appImageExists(previous.imageUri!))) {
      logger.error('Cannot restore the previous app container: its image is gone — redeploy or promote to fix it', {
        previousId,
        projectSlug,
      });
      return;
    }
    await startDeploymentImage(previous, projectSlug);
  } catch (err) {
    logger.error('Failed to restore the previous app container — promote the current deployment again to fix it', {
      previousId,
      projectSlug,
      err,
    });
  }
}

/**
 * Promote/rollback without a rebuild: make a READY deployment current.
 * STATIC is a pointer switch. DYNAMIC first swaps the project's app container
 * to the target's own image (a Docker step that can't be part of the
 * transaction), then one transaction does target READY -> RUNNING, the
 * project pointer and old current RUNNING -> READY. If the transaction loses,
 * the previous container is put back. A per-project Redis lock keeps two
 * switches (or a switch and a build going live) from interleaving their
 * container swaps.
 */
async function switchLiveDeployment(
  targetId: string,
  projectId: string,
  meta: { reason: string; triggeredBy: string }
): Promise<Deployment> {
  const switched = await withRedisLock(switchLockKey(projectId), USER_SWITCH_LOCK, async () => {
    const [target, project] = await Promise.all([
      prisma.deployment.findUnique({ where: { id: targetId } }),
      prisma.project.findUnique({ where: { id: projectId }, select: { slug: true, activeDeploymentId: true } }),
    ]);
    if (!target || !project) throw new NotFoundError('Deployment not found', 'DEPLOYMENT_NOT_FOUND');

    // Already current: nothing to switch.
    if (target.status === 'RUNNING' && project.activeDeploymentId === target.id) return { row: target, changed: false };

    if (target.status !== 'READY' || !hasInstantOutput(target)) {
      throw new ConflictError(
        target.outputDeletedAt
          ? 'This deployment\'s output was deleted by retention — roll back to it to rebuild it'
          : target.type === 'DYNAMIC' && !isPerDeploymentImage(target)
            ? 'This deployment was built before images were kept per deployment — roll back to it to rebuild it'
            : `A ${target.status.toLowerCase()} deployment can't be made current`,
        'DEPLOYMENT_NOT_PROMOTABLE'
      );
    }

    const data: Prisma.DeploymentUpdateManyMutationInput = { promotedAt: new Date() };
    const previousId = project.activeDeploymentId;
    let swapped = false;

    if (target.type === 'DYNAMIC') {
      if (!(await deploymentEngine.appImageExists(target.imageUri!))) {
        // Removed outside Dreamer (docker image prune, a disk cleanup). Record
        // it, so the UI stops offering an instant switch, and refuse.
        await prisma.deployment.updateMany({ where: { id: target.id, outputDeletedAt: null }, data: { outputDeletedAt: new Date() } });
        throw new ConflictError(
          'This deployment\'s image is no longer on this server — roll back to it to rebuild it',
          'DEPLOYMENT_NOT_PROMOTABLE'
        );
      }
      const handle = await startDeploymentImage(target, project.slug);
      Object.assign(data, containerFields(handle!));
      swapped = true;
    }

    let claimed: Deployment | null;
    try {
      claimed = await claimTransition(target.id, ['READY'], 'RUNNING', data, {
        reason: meta.reason,
        triggeredBy: meta.triggeredBy,
        onClaimed: (tx, row) => pointProjectAt(tx, row),
      });
    } catch (err) {
      if (swapped) await restoreLiveContainer(previousId, project.slug);
      throw err;
    }
    if (!claimed) {
      if (swapped) await restoreLiveContainer(previousId, project.slug);
      throw new ConflictError('This deployment changed while switching to it — refresh and try again', 'DEPLOYMENT_NOT_PROMOTABLE');
    }
    return { row: claimed, changed: true };
  });

  if (switched.changed) await invalidateProjectRoutes(projectId);
  return switched.row;
}

/**
 * POST /api/deployments/:id/rollback.
 *
 * INSTANT when the target's output still exists — a READY deployment, or the
 * RUNNING current one (a no-op): a pointer switch for STATIC, a container
 * swap to the target's own image for DYNAMIC; no build either way.
 * Otherwise (STOPPED, retention deleted the output, a DYNAMIC image that's
 * gone or predates per-deployment tags) it REBUILDS the target's commit as a
 * new deployment, with the env the target was built with.
 */
export async function rollbackDeployment(
  deploymentId: string,
  userId: string,
  meta: AuditMeta
): Promise<{ deployment: PublicDeployment; mode: RollbackMode }> {
  const target = await assertDeploymentOwnership(deploymentId, userId);

  if (!ROLLBACK_TARGET_STATUSES.includes(target.status)) {
    throw new BadRequestError(
      'Can only roll back to a deployment that previously ran successfully',
      'INVALID_ROLLBACK_TARGET'
    );
  }

  // A DYNAMIC image removed outside Dreamer: rebuild instead of refusing.
  const imageGone =
    hasInstantOutput(target) &&
    target.type === 'DYNAMIC' &&
    target.status === 'READY' &&
    !(await deploymentEngine.appImageExists(target.imageUri!));
  if (imageGone) {
    await prisma.deployment.updateMany({ where: { id: target.id, outputDeletedAt: null }, data: { outputDeletedAt: new Date() } });
  }

  if (hasInstantOutput(target) && !imageGone) {
    const live = await switchLiveDeployment(target.id, target.projectId, {
      reason: 'Instant rollback',
      triggeredBy: 'user',
    });
    await audit(userId, 'deployment.rollback', meta, {
      resourceType: 'deployment',
      resourceId: live.id,
      metadata: { mode: 'instant' },
    });
    return { deployment: toPublicDeployment(live), mode: 'instant' };
  }

  if (!target.commitHash) {
    throw new BadRequestError(
      'This deployment has no recorded commit to roll back to',
      'ROLLBACK_COMMIT_UNKNOWN'
    );
  }

  const created = await createDeploymentInternal(
    target.projectId,
    userId,
    {
      branch: target.branch ?? undefined,
      commitHash: target.commitHash,
      triggeredBy: 'rollback',
      envFromDeploymentId: target.id,
    },
    meta
  );

  await audit(userId, 'deployment.rollback', meta, {
    resourceType: 'deployment',
    resourceId: created.id,
    metadata: { rolledBackFromDeploymentId: deploymentId, mode: 'rebuild' },
  });

  return { deployment: created, mode: 'rebuild' };
}

/**
 * POST /api/deployments/:id/promote. Same switch as an instant rollback, for
 * a READY deployment (typically a newer one, e.g. after rolling back). Never
 * rebuilds: a deployment whose output is gone answers 409.
 */
export async function promoteDeployment(
  deploymentId: string,
  userId: string,
  meta: AuditMeta
): Promise<{ deployment: PublicDeployment; mode: RollbackMode }> {
  const target = await assertDeploymentOwnership(deploymentId, userId);
  const live = await switchLiveDeployment(target.id, target.projectId, { reason: 'Promoted', triggeredBy: 'user' });
  await audit(userId, 'deployment.promote', meta, { resourceType: 'deployment', resourceId: live.id });
  return { deployment: toPublicDeployment(live), mode: 'instant' };
}

/** PATCH /api/deployments/:id { isPinned } — pinned outputs are never deleted by retention. */
export async function updateDeploymentSettings(
  deploymentId: string,
  userId: string,
  input: { isPinned: boolean },
  meta: AuditMeta
): Promise<PublicDeployment> {
  await assertDeploymentOwnership(deploymentId, userId);
  const updated = await prisma.deployment.update({ where: { id: deploymentId }, data: { isPinned: input.isPinned } });
  await audit(userId, input.isPinned ? 'deployment.pin' : 'deployment.unpin', meta, {
    resourceType: 'deployment',
    resourceId: deploymentId,
  });
  return toPublicDeployment(updated);
}

/**
 * Stop, race-free in every status (mirrored from apps/api-server): every
 * branch either wins a conditional claim or re-reads and handles the status
 * the row moved to. STARTING only flags cancelRequested; handleImageReady
 * checks it before swapping the app container. Outputs are NOT deleted on
 * stop (retention does that), except the legacy shared prefix of a
 * pre-per-deployment current deployment, which is deleted as before (minus
 * the per-deployment folders inside it).
 */
export async function stopDeployment(
  deploymentId: string,
  userId: string,
  meta: AuditMeta
): Promise<PublicDeployment> {
  const deployment = await assertDeploymentOwnership(deploymentId, userId);
  return stopOwnedDeployment(deployment, userId, meta);
}

const MAX_STOP_PASSES = 5;

// Starting a build container takes seconds, retries included; matches the dashboard's "Stuck" threshold.
const ABANDONED_LAUNCH_MS = 15 * 60 * 1000;

async function launchIsAbandoned(deployment: Deployment): Promise<boolean> {
  const launch = await prisma.deploymentStateTransition.findFirst({
    where: { deploymentId: deployment.id, toStatus: 'LAUNCHING' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return launch !== null && Date.now() - launch.createdAt.getTime() > ABANDONED_LAUNCH_MS;
}

/**
 * The body of stopDeployment, minus the ownership lookup — teardownDeletedProject
 * reuses it for an already soft-deleted project. Callers MUST have
 * established ownership.
 */
async function stopOwnedDeployment(owned: Deployment, userId: string, meta: AuditMeta): Promise<PublicDeployment> {
  const deploymentId = owned.id;
  let deployment: Deployment = owned;
  const reread = async () => {
    deployment = await prisma.deployment.findUniqueOrThrow({ where: { id: deploymentId } });
  };

  for (let pass = 0; pass < MAX_STOP_PASSES; pass++) {
    if (NON_STOPPABLE_STATUSES.includes(deployment.status)) {
      if (pass > 0) return toPublicDeployment(deployment);
      throw new ConflictError(
        `Cannot stop a deployment that is already ${deployment.status.toLowerCase()}`,
        'DEPLOYMENT_NOT_STOPPABLE'
      );
    }

    switch (deployment.status) {
      case 'QUEUED': {
        const cancelled = await claimTransition(deploymentId, ['QUEUED'], 'CANCELLED', {}, {
          reason: 'Cancelled by user before the build started',
          triggeredBy: 'user',
        });
        if (!cancelled) break;
        await buildQueue.remove(deploymentId).catch((err) => {
          logger.error('Failed to remove queued build job', { deploymentId, err });
        });
        await flushDeploymentLogs(deploymentId);
        await audit(userId, 'deployment.cancel', meta, { resourceType: 'deployment', resourceId: deploymentId });
        return toPublicDeployment(cancelled);
      }

      case 'LAUNCHING': {
        const { count } = await prisma.deployment.updateMany({
          where: { id: deploymentId, status: 'LAUNCHING' },
          data: { cancelRequested: true },
        });
        if (count === 0) break;
        await audit(userId, 'deployment.cancel', meta, { resourceType: 'deployment', resourceId: deploymentId });
        await reread();
        if (deployment.buildContainerId) {
          await deploymentEngine.stopBuildTask(deployment.buildContainerId).catch((err) => {
            logger.error('docker rm on build container failed', { deploymentId, err });
          });
          const stopped = await claimTransition(deploymentId, ['LAUNCHING', 'BUILDING'], 'STOPPED', {}, {
            reason: 'Cancelled by user while the build was launching',
            triggeredBy: 'user',
          });
          if (stopped) {
            await flushDeploymentLogs(deploymentId);
            return toPublicDeployment(stopped);
          }
          await reread();
        }
        // Claimed long ago and still no build container: the worker died
        // mid-launch, so nobody is left to finish the cancel. If it does come
        // back with a container, it sees cancelRequested and removes it itself.
        if (deployment.status === 'LAUNCHING' && (await launchIsAbandoned(deployment))) {
          const cancelled = await claimTransition(deploymentId, ['LAUNCHING'], 'CANCELLED', {}, {
            triggeredBy: 'user',
            reason: 'Cancelled by user; the build never launched',
          });
          if (cancelled) return toPublicDeployment(cancelled);
          await reread();
        }
        // No container yet: build.worker.ts finishes the cancel once it has one.
        return toPublicDeployment(deployment);
      }

      case 'BUILDING':
      case 'UPLOADING': {
        if (deployment.buildContainerId) {
          await deploymentEngine.stopBuildTask(deployment.buildContainerId).catch((err) => {
            logger.error('docker rm on build container failed', { deploymentId, err });
          });
        }
        const stopped = await claimTransition(deploymentId, ['BUILDING', 'UPLOADING'], 'STOPPED', {}, {
          reason: 'Stopped by user',
          triggeredBy: 'user',
        });
        if (!stopped) break;
        await flushDeploymentLogs(deploymentId);
        await audit(userId, 'deployment.stop', meta, { resourceType: 'deployment', resourceId: deploymentId });
        return toPublicDeployment(stopped);
      }

      case 'STARTING': {
        const { count } = await prisma.deployment.updateMany({
          where: { id: deploymentId, status: 'STARTING' },
          data: { cancelRequested: true },
        });
        if (count === 0) break;
        await audit(userId, 'deployment.stop', meta, { resourceType: 'deployment', resourceId: deploymentId });
        await reread();
        return toPublicDeployment(deployment);
      }

      case 'RUNNING':
      case 'SLEEPING':
      case 'WAKING': {
        let wasCurrent = false;
        const stopped = await claimTransition(deploymentId, ['RUNNING', 'SLEEPING', 'WAKING'], 'STOPPED', {}, {
          reason: 'Stopped by user',
          triggeredBy: 'user',
          onClaimed: async (tx) => {
            const { count } = await tx.project.updateMany({
              where: { id: deployment.projectId, activeDeploymentId: deploymentId },
              data: { activeDeploymentId: null },
            });
            wasCurrent = count === 1;
          },
        });
        if (!stopped) break;
        if (wasCurrent) await takeSiteDown(stopped);
        await audit(userId, 'deployment.stop', meta, { resourceType: 'deployment', resourceId: deploymentId });
        return toPublicDeployment(stopped);
      }

      case 'READY': {
        const stopped = await claimTransition(deploymentId, ['READY'], 'STOPPED', {}, { reason: 'Stopped by user', triggeredBy: 'user' });
        if (!stopped) break;
        await audit(userId, 'deployment.stop', meta, { resourceType: 'deployment', resourceId: deploymentId });
        return toPublicDeployment(stopped);
      }

      default:
        throw new ConflictError(`Cannot stop a ${deployment.status.toLowerCase()} deployment`, 'DEPLOYMENT_NOT_STOPPABLE');
    }

    await reread();
  }

  throw new ConflictError('The deployment kept changing state while stopping it — try again', 'DEPLOYMENT_STOP_RACE');
}

async function takeSiteDown(stopped: Deployment): Promise<void> {
  const project = await prisma.project.findUnique({ where: { id: stopped.projectId }, select: { slug: true } });
  if (!project) return;

  if (stopped.type === 'DYNAMIC') {
    // Removes the running container; the image stays for promote/retention.
    const containerName = stopped.appContainerName ?? appContainerNameFor(project.slug);
    try {
      await deploymentEngine.stopDynamicApp(containerName);
    } catch (err) {
      logger.error('app container teardown failed', { deploymentId: stopped.id, err });
    }
  } else if (isLegacyOutputPrefix(stopped.outputPrefix, project.slug)) {
    try {
      await deleteS3Prefix(legacyOutputPrefix(project.slug), { keep: (key) => isPerDeploymentKey(key, project.slug) });
      await prisma.deployment.update({ where: { id: stopped.id }, data: { outputDeletedAt: new Date() } });
    } catch (err) {
      logger.error('MinIO cleanup failed', { deploymentId: stopped.id, err });
    }
  }
  // Per-deployment STATIC output is kept: retention deletes it later.

  await invalidateRouteCache(project.slug, stopped.projectId);
}

/**
 * Called by project.service.ts's softDeleteProject AFTER the project row is
 * marked deleted. Stops every in-flight build and the live deployment through
 * stopOwnedDeployment, removes a DYNAMIC project's app container and every
 * image it has (all per-deployment tags + the legacy per-project tag), marks
 * every output deleted (the caller deletes all of `__outputs/{slug}/`,
 * per-deployment folders included), clears activeDeploymentId and
 * invalidates the route cache.
 *
 * Best effort throughout: every failure is logged and skipped, never thrown.
 */
export async function teardownDeletedProject(
  project: Pick<Project, 'id' | 'slug' | 'detectedDeploymentType'>,
  userId: string,
  meta: AuditMeta
): Promise<void> {
  try {
    const current = await prisma.project.findUnique({
      where: { id: project.id },
      select: { activeDeploymentId: true },
    });
    const toStop = await prisma.deployment.findMany({
      where: {
        projectId: project.id,
        OR: [
          { status: { in: ACTIVE_STATUSES } },
          ...(current?.activeDeploymentId ? [{ id: current.activeDeploymentId, status: 'RUNNING' as const }] : []),
        ],
      },
    });

    for (const deployment of toStop) {
      try {
        await stopOwnedDeployment(deployment, userId, meta);
      } catch (err) {
        logger.error('Failed to stop deployment while deleting project', {
          projectId: project.id,
          deploymentId: deployment.id,
          err,
        });
      }
    }
  } catch (err) {
    logger.error('Failed to look up deployments to stop while deleting project', { projectId: project.id, err });
  }

  // A stopped DYNAMIC deployment that wasn't current, or a STARTING one whose
  // stop only flagged cancelRequested, can leave the container behind — the
  // container (one per project) always goes here, then its images.
  if (project.detectedDeploymentType === 'DYNAMIC') {
    try {
      await deploymentEngine.stopDynamicApp(appContainerNameFor(project.slug));
    } catch (err) {
      logger.error('App container teardown failed while deleting project', { projectId: project.id, err });
    }
    try {
      await deploymentEngine.removeProjectImages(project.slug);
    } catch (err) {
      logger.error('Image cleanup failed while deleting project', { projectId: project.id, err });
    }
  }

  try {
    await prisma.deployment.updateMany({
      where: { projectId: project.id, outputDeletedAt: null },
      data: { outputDeletedAt: new Date() },
    });
  } catch (err) {
    logger.error('Failed to mark outputs deleted while deleting project', { projectId: project.id, err });
  }

  try {
    await prisma.project.update({ where: { id: project.id }, data: { activeDeploymentId: null } });
  } catch (err) {
    logger.error('Failed to clear activeDeploymentId while deleting project', { projectId: project.id, err });
  }

  // Swallows its own errors.
  await invalidateRouteCache(project.slug, project.id);
}

export async function listDeploymentsForProject(
  projectId: string,
  userId: string,
  {
    cursor,
    limit,
    branch,
    status,
    environment,
    dateFrom,
    dateTo,
  }: {
    cursor?: string;
    limit: number;
    branch?: string;
    status?: DeploymentStatus;
    environment?: 'PRODUCTION' | 'PREVIEW';
    dateFrom?: Date;
    dateTo?: Date;
  }
): Promise<{ deployments: PublicDeployment[]; nextCursor: string | null }> {
  await assertProjectOwnership(projectId, userId);

  const rows = await prisma.deployment.findMany({
    where: {
      projectId,
      ...(branch ? { branch } : {}),
      ...(status ? { status } : {}),
      ...(environment ? { environment } : {}),
      ...(dateFrom || dateTo
        ? { createdAt: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return {
    deployments: page.map(toPublicDeployment),
    nextCursor: hasMore ? page[page.length - 1]!.id : null,
  };
}

export async function getDeploymentDetail(deploymentId: string, userId: string): Promise<DeploymentDetail> {
  const deployment = await assertDeploymentOwnership(deploymentId, userId);

  return {
    ...toPublicDeployment(deployment),
    stateTransitions: deployment.stateTransitions.map((transition) => ({
      id: transition.id,
      fromStatus: transition.fromStatus,
      toStatus: transition.toStatus,
      reason: transition.reason,
      createdAt: transition.createdAt,
    })),
  };
}

export async function listDeploymentLogs(
  deploymentId: string,
  userId: string,
  { after, limit }: { after: number; limit: number }
): Promise<PublicLogLine[]> {
  await assertDeploymentOwnership(deploymentId, userId);

  const logs = await prisma.deploymentLog.findMany({
    where: { deploymentId, sequence: { gt: after } },
    orderBy: { sequence: 'asc' },
    take: limit,
  });

  return logs.map(toPublicLogLine);
}

export interface TransitionOptions {
  reason?: string;
  errorCode?: string;
  errorMessage?: string;
  errorStep?: string;
  url?: string;
  triggeredBy?: string;
  metadata?: Prisma.InputJsonValue;
  uploadedFileCount?: number;
}

/**
 * Event-driven status change, through claimTransition (EVENT_FROM), so a late
 * or duplicate event returns null instead of overwriting a stopped row.
 * RUNNING also makes the deployment current and demotes the previous one to
 * READY, in the same transaction.
 */
export async function transitionDeploymentStatus(
  deploymentId: string,
  toStatus: DeploymentStatus,
  opts: TransitionOptions = {}
): Promise<Deployment | null> {
  const data: Prisma.DeploymentUpdateManyMutationInput = {
    url: opts.url,
    errorMessage: opts.errorMessage,
    errorCode: opts.errorCode,
    errorStep: opts.errorStep,
    uploadedFileCount: opts.uploadedFileCount,
  };
  const meta = { reason: opts.reason, triggeredBy: opts.triggeredBy, metadata: opts.metadata };

  const updated =
    toStatus === 'RUNNING'
      ? await goLive(deploymentId, EVENT_FROM.RUNNING, data, meta)
      : await claimTransition(deploymentId, EVENT_FROM[toStatus], toStatus, data, meta);

  if (!updated) {
    logger.info('Status event ignored: the deployment is no longer in a state it applies to', { deploymentId, toStatus });
    return null;
  }

  // The build's last log lines go out before its final status does.
  if (LOG_FLUSH_STATUSES.includes(toStatus)) await flushDeploymentLogs(deploymentId);
  return updated;
}

/**
 * Sole writer of commitHash/commitMessage/commitAuthor, kept separate from
 * transitionDeploymentStatus because this isn't a status change — build-
 * engine reports commit info once, early, independent of surrounding status
 * transitions. Called from realtime/log-relay.ts on a `commit_info` event.
 */
export interface CommitInfo {
  commitHash: string;
  commitMessage?: string;
  commitAuthor?: string;
}

export async function recordCommitInfo(deploymentId: string, info: CommitInfo): Promise<void> {
  await prisma.deployment.update({
    where: { id: deploymentId },
    data: {
      commitHash: info.commitHash,
      commitMessage: info.commitMessage,
      commitAuthor: info.commitAuthor,
    },
  });
}

/** true when a stop was requested (or someone else already finished the row) while STARTING. */
async function startingAborted(deploymentId: string): Promise<boolean> {
  const row = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    select: { status: true, cancelRequested: true },
  });
  return !row || row.status !== 'STARTING' || row.cancelRequested;
}

async function finishStartingAsStopped(deploymentId: string): Promise<Deployment | null> {
  const stopped = await claimTransition(deploymentId, ['STARTING'], 'STOPPED', {}, {
    reason: 'Stopped by user while the container was starting',
    triggeredBy: 'user',
  });
  await flushDeploymentLogs(deploymentId);
  return stopped;
}

/**
 * The DYNAMIC hand-off point, called from log-relay when build-engine's
 * docker-build.js reports `image_ready`.
 *
 *  1. Claim BUILDING -> STARTING. Losing the claim (stopped, failed, or a
 *     duplicate event) means do nothing — unless it's this same image still
 *     STARTING, i.e. a previous owner died mid-way (crash recovery).
 *  2. Under the project's switch lock (so a promote/rollback can't swap the
 *     container at the same time): boot the new container under a staging
 *     name, health-check it, and only swap it in if no stop was requested
 *     meanwhile (deployDynamicApp's shouldAbort) — a stop mid-STARTING
 *     leaves the live container untouched.
 *  3. Claim STARTING -> RUNNING only while cancelRequested is still false. If
 *     that claim loses (a stop landed in the last instant), put the previous
 *     deployment's image back, so the container and the database agree.
 */
export async function handleImageReady(
  deploymentId: string,
  event: DeploymentImageReadyEvent
): Promise<Deployment | null> {
  let deployment = await claimTransition(
    deploymentId,
    ['BUILDING'],
    'STARTING',
    { imageUri: event.imageUri, imageSizeBytes: event.imageSizeBytes ?? null },
    { reason: 'Image built — starting container', triggeredBy: 'build-engine' }
  );

  if (!deployment) {
    const current = await prisma.deployment.findUnique({ where: { id: deploymentId } });
    // Crash recovery: an earlier api-server process claimed STARTING for this
    // same image and died before finishing (its stream entry was reclaimed).
    // log-relay heartbeats entries while processing, so a live owner's entry
    // is never reclaimed — the only way to get here mid-STARTING is a dead owner.
    if (current?.status === 'STARTING' && current.imageUri === event.imageUri) {
      logger.warn('Resuming a STARTING deployment whose previous owner did not finish', { deploymentId });
      deployment = current;
    } else {
      logger.info('image_ready ignored: the deployment is no longer BUILDING', { deploymentId, status: current?.status });
      return null;
    }
  }

  const project = await prisma.project.findUnique({
    where: { id: deployment.projectId },
    select: { id: true, slug: true, deletedAt: true },
  });
  if (!project || project.deletedAt) {
    const failed = await claimTransition(deploymentId, ['STARTING'], 'FAILED', {
      errorCode: 'PROJECT_NOT_FOUND',
      errorMessage: 'Project no longer exists',
      errorStep: 'start',
    }, { reason: 'Project no longer exists', triggeredBy: 'api' });
    await flushDeploymentLogs(deploymentId);
    return failed;
  }

  if (await startingAborted(deploymentId)) return finishStartingAsStopped(deploymentId);

  const starting = deployment;
  try {
    const live = await withRedisLock(switchLockKey(project.id), BACKGROUND_SWITCH_LOCK, async () => {
      if (await startingAborted(deploymentId)) return null;
      const fresh = await prisma.project.findUnique({ where: { id: project.id }, select: { activeDeploymentId: true } });
      const previousId = fresh?.activeDeploymentId ?? null;

      // The env this deployment was created with (its snapshot), so a later
      // fast restore of this image brings back exactly this env too.
      const handle = await startDeploymentImage({ ...starting, imageUri: event.imageUri }, project.slug, {
        shouldAbort: () => startingAborted(deploymentId),
      });
      if (!handle) return null; // aborted before the swap: the old container still serves

      const claimed = await claimTransition(
        deploymentId,
        ['STARTING'],
        'RUNNING',
        { url: event.url, ...containerFields(handle) },
        {
          reason: 'Container is up',
          triggeredBy: 'build-engine',
          extraWhere: { cancelRequested: false },
          onClaimed: (tx, row) => pointProjectAt(tx, row),
        }
      );
      // Lost only to a stop landing in the last instant: the new container
      // is already swapped in — put the previous deployment's image back.
      if (!claimed) await restoreLiveContainer(previousId, project.slug);
      return claimed;
    });

    if (!live) return finishStartingAsStopped(deploymentId);

    await invalidateRouteCache(project.slug, project.id);
    await flushDeploymentLogs(deploymentId);
    return live;
  } catch (err) {
    const failed = await claimTransition(deploymentId, ['STARTING'], 'FAILED', {
      errorCode: 'CONTAINER_DEPLOY_FAILED',
      errorMessage: err instanceof Error ? err.message : 'Unknown container deploy error',
      errorStep: 'start',
    }, { reason: 'Failed to start container', triggeredBy: 'api' });
    await flushDeploymentLogs(deploymentId);
    return failed ?? prisma.deployment.findUnique({ where: { id: deploymentId } });
  }
}

/**
 * Buffered log write (see log-buffer.ts). Resolves once the line's batch is
 * stored; log-relay doesn't wait for it and emits through the buffer's
 * emitter instead, in sequence order.
 */
export function appendLogLine(deploymentId: string, line: BufferedLogLine): Promise<PublicLogLine> {
  return deploymentLogBuffer.push(deploymentId, line);
}
