import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { deleteS3Prefix } from '../lib/s3-client';
import { deploymentEngine, isPerDeploymentImage } from './deployment-engine';
import { deploymentOutputPrefix, isLegacyOutputPrefix, isPerDeploymentKey, legacyOutputPrefix } from './output-layout';
import { BACKGROUND_SWITCH_LOCK, switchLockKey, withRedisLock } from './project-lock';
import type { DeploymentStatus, DeploymentType } from '../generated/prisma/client';

/**
 * Output retention. Every deployment keeps its own MinIO folder (STATIC) or
 * its own Docker image (DYNAMIC, `dreamer-app-{slug}:{deploymentId}`), so
 * something has to delete old ones before they fill the disk. Per project
 * this keeps:
 *   - the current deployment (project.activeDeploymentId),
 *   - every pinned deployment,
 *   - plus the newest DEPLOYMENT_RETENTION_COUNT (default 5) other promotable outputs
 *     (RUNNING/READY — the ones promote/rollback can switch to without a rebuild),
 * and deletes the output of everything else that is finished, then sets
 * outputDeletedAt. A deleted output can still be rolled back to; it is
 * rebuilt from its commit instead of switched to.
 *
 * The default is lower than the hosted platform's (10) on purpose: a
 * DYNAMIC image is hundreds of MB on a single VPS disk.
 */

export const DEFAULT_RETENTION_COUNT = 5;

export function retentionCount(): number {
  const parsed = Number.parseInt(process.env.DEPLOYMENT_RETENTION_COUNT ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : DEFAULT_RETENTION_COUNT;
}

/** Builds still writing their output. Never touched. */
const IN_FLIGHT: DeploymentStatus[] = ['QUEUED', 'LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING'];
/** Outputs promote/rollback can switch to without a rebuild — the ones worth keeping. */
const PROMOTABLE: DeploymentStatus[] = ['RUNNING', 'READY', 'SLEEPING', 'WAKING'];

export interface RetentionRow {
  id: string;
  status: DeploymentStatus;
  type: DeploymentType | null;
  createdAt: Date;
  isPinned: boolean;
  outputDeletedAt: Date | null;
  outputPrefix: string | null;
  imageUri: string | null;
}

export interface RetentionPlan {
  keep: string[];
  remove: RetentionRow[];
  /** True when the legacy shared `__outputs/{slug}/` content can go: no remaining row still serves from it. */
  deleteLegacyRoot: boolean;
}

/** Pure: decides which outputs of ONE project to delete. */
export function selectRetention(
  rows: RetentionRow[],
  opts: { keepCount: number; activeDeploymentId: string | null; projectSlug: string }
): RetentionPlan {
  const live = rows.filter((r) => r.outputDeletedAt === null);
  const keep = new Set<string>();

  for (const r of live) {
    if (r.id === opts.activeDeploymentId || r.isPinned || IN_FLIGHT.includes(r.status)) keep.add(r.id);
  }

  // N is on top of the current and pinned ones, not including them.
  const newestPromotable = live
    .filter((r) => PROMOTABLE.includes(r.status) && !keep.has(r.id))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, opts.keepCount);
  for (const r of newestPromotable) keep.add(r.id);

  const remove = live.filter((r) => !keep.has(r.id));

  // The legacy root is shared by every pre-per-deployment STATIC row. Only
  // delete its content once no kept row (current, pinned, recent, or a build
  // still uploading the old way) would serve from it.
  const usesLegacyRoot = (r: RetentionRow) => r.type !== 'DYNAMIC' && isLegacyOutputPrefix(r.outputPrefix, opts.projectSlug);
  const deleteLegacyRoot = remove.some(usesLegacyRoot) && !live.some((r) => keep.has(r.id) && usesLegacyRoot(r));

  return { keep: [...keep], remove, deleteLegacyRoot };
}

/** One project's sweep. Holds the project's switch lock so a promote can't target an output mid-delete. */
export async function applyRetentionForProject(
  project: { id: string; slug: string },
  keepCount = retentionCount()
): Promise<{ removed: number }> {
  return withRedisLock(switchLockKey(project.id), BACKGROUND_SWITCH_LOCK, async () => {
    const fresh = await prisma.project.findUnique({ where: { id: project.id }, select: { activeDeploymentId: true } });
    const rows = await prisma.deployment.findMany({
      where: { projectId: project.id, outputDeletedAt: null },
      select: {
        id: true,
        status: true,
        type: true,
        createdAt: true,
        isPinned: true,
        outputDeletedAt: true,
        outputPrefix: true,
        imageUri: true,
      },
    });

    const plan = selectRetention(rows, {
      keepCount,
      activeDeploymentId: fresh?.activeDeploymentId ?? null,
      projectSlug: project.slug,
    });
    if (plan.remove.length === 0) return { removed: 0 };

    let removed = 0;

    for (const row of plan.remove) {
      try {
        // Per-deployment folder only, and only when it is exactly this row's
        // own folder — never a prefix that could cover other deployments.
        if (row.outputPrefix && row.outputPrefix === deploymentOutputPrefix(project.slug, row.id)) {
          await deleteS3Prefix(row.outputPrefix);
        }
        // Only a row's OWN image tag, never the legacy per-project tag that
        // other rows (and possibly the running container) share.
        if (row.type === 'DYNAMIC' && isPerDeploymentImage(row)) {
          await deploymentEngine.removeAppImage(row.imageUri!);
        }
        await prisma.deployment.updateMany({
          where: { id: row.id, outputDeletedAt: null },
          data: { outputDeletedAt: new Date() },
        });
        removed++;
      } catch (err) {
        logger.error('Retention: failed to delete a deployment output (will retry next sweep)', {
          projectId: project.id,
          deploymentId: row.id,
          err,
        });
      }
    }

    if (plan.deleteLegacyRoot) {
      try {
        await deleteS3Prefix(legacyOutputPrefix(project.slug), {
          keep: (key) => isPerDeploymentKey(key, project.slug),
        });
      } catch (err) {
        logger.error('Retention: failed to delete the legacy shared output', { projectId: project.id, err });
      }
    }

    return { removed };
  });
}

/** The repeatable job body: every non-deleted project that still has outputs. */
export async function runRetentionSweep(): Promise<{ projects: number; removed: number }> {
  const projects = await prisma.project.findMany({
    where: { deletedAt: null, deployments: { some: { outputDeletedAt: null } } },
    select: { id: true, slug: true },
  });

  let removed = 0;
  for (const project of projects) {
    try {
      removed += (await applyRetentionForProject(project)).removed;
    } catch (err) {
      logger.error('Retention sweep failed for project', { projectId: project.id, err });
    }
  }
  return { projects: projects.length, removed };
}
