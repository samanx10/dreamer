import { prisma } from '../lib/prisma';
import { announceDeploymentChange } from '../realtime/deployment-events';
import type { Deployment, DeploymentStatus, Prisma } from '../generated/prisma/client';
import { enqueueDispatch } from '../notifications/notification.queue';
import { recordNotificationEvent } from '../notifications/outbox';

/**
 * Race-free deployment status writes (#4).
 *
 * Every status change goes through claimTransition: one transaction that
 * re-reads the row, updates it only if its status is still one of the
 * expected `from` statuses (`UPDATE ... WHERE id = ? AND status = ?`), and
 * writes the DeploymentStateTransition row. Postgres serializes concurrent
 * UPDATEs of one row and re-checks the WHERE after waiting, so of two racing
 * claims exactly one matches; the other gets `null` and must treat that as
 * "someone else already moved this deployment" — a no-op, never an error.
 *
 * Mirrored from apps/api-server. local-engine's database has no transition
 * trigger, so EVENT_FROM below is the only guard here.
 */

export type Tx = Prisma.TransactionClient;

export const TERMINAL_STATUSES_FOR_WRITES: DeploymentStatus[] = ['STOPPED', 'FAILED', 'CANCELLED'];

/**
 * Which statuses an event-driven transition (build-engine / build.worker via
 * the stream, or a direct service call) may start from. Narrower than the
 * trigger on purpose:
 *   - RUNNING is reached only from the build path here. READY -> RUNNING is
 *     promote/rollback (switchLiveDeployment) and RUNNING -> READY is the
 *     demotion inside a go-live; neither is an "event".
 *   - STOPPED from RUNNING/READY is only the user's stop path, which also
 *     has to clear activeDeploymentId; an event never does that.
 */
export const EVENT_FROM: Record<DeploymentStatus, DeploymentStatus[]> = {
  QUEUED: [],
  LAUNCHING: ['QUEUED'],
  BUILDING: ['LAUNCHING'],
  UPLOADING: ['BUILDING'],
  STARTING: ['BUILDING'],
  RUNNING: ['BUILDING', 'UPLOADING', 'STARTING'],
  READY: [],
  SLEEPING: ['RUNNING'],
  WAKING: ['SLEEPING'],
  STOPPED: ['LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING'],
  FAILED: ['QUEUED', 'LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING'],
  CANCELLED: ['QUEUED', 'LAUNCHING'],
  ERROR: [],
};

export interface ClaimMeta {
  reason?: string;
  triggeredBy?: string;
  metadata?: Prisma.InputJsonValue;
  /**
   * Extra conditions on the claiming UPDATE, e.g. `{ cancelRequested: false }`
   * so a go-live loses to a stop request that landed in the meantime.
   */
  extraWhere?: Prisma.DeploymentWhereInput;
  /** Runs inside the same transaction after a successful claim (e.g. repointing the project). */
  onClaimed?: (tx: Tx, claimed: Deployment, previousStatus: DeploymentStatus) => Promise<void>;
  /** Join a transaction the caller already has open instead of starting one. */
  tx?: Tx;
}

/** Timestamp columns that follow from entering `toStatus`, given the row as it is now. */
export function timestampPatchFor(current: Deployment, toStatus: DeploymentStatus, now = new Date()) {
  const patch: Prisma.DeploymentUpdateManyMutationInput = {};
  if (toStatus === 'BUILDING' && !current.buildStartedAt) patch.buildStartedAt = now;
  if ((toStatus === 'UPLOADING' || toStatus === 'STARTING') && !current.buildFinishedAt) {
    patch.buildFinishedAt = now;
    if (current.buildStartedAt) patch.buildDurationMs = now.getTime() - current.buildStartedAt.getTime();
  }
  if (toStatus === 'RUNNING' && !current.deployedAt) patch.deployedAt = now;
  if (TERMINAL_STATUSES_FOR_WRITES.includes(toStatus)) patch.stoppedAt = now;
  return patch;
}

const MAX_CLAIM_ATTEMPTS = 3;

/** Rows changed in a claim's open transaction, nested claims included; announced once it has committed. */
const changedInTx = new WeakMap<Tx, Deployment[]>();

/**
 * Moves `deploymentId` to `toStatus` if, and only if, it is currently in one
 * of `fromStatuses`. Returns the updated row, or null when the row is gone or
 * in some other status (a lost race). Callers treat null as a no-op.
 *
 * Writes `data` in the same UPDATE as the status, so e.g. the URL and the
 * RUNNING status can never be observed apart.
 *
 * A finished build (live or failed) also records its notification event in the
 * same transaction (notifications/outbox.ts). Winning the claim is what makes
 * that one event per outcome.
 *
 * Open pages hear about every change from here (realtime/deployment-events.ts), so
 * callers don't announce anything themselves.
 */
export async function claimTransition(
  deploymentId: string,
  fromStatuses: DeploymentStatus[],
  toStatus: DeploymentStatus,
  data: Prisma.DeploymentUpdateManyMutationInput = {},
  meta: ClaimMeta = {}
): Promise<Deployment | null> {
  let eventId: string | null = null;
  const run = async (tx: Tx): Promise<Deployment | null> => {
    for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt++) {
      const current = await tx.deployment.findUnique({ where: { id: deploymentId } });
      if (!current || !fromStatuses.includes(current.status)) return null;

      // `status = current.status` rather than `status IN fromStatuses`: same
      // guarantee, and the transition row records the exact from-status.
      const { count } = await tx.deployment.updateMany({
        where: { id: deploymentId, status: current.status, ...(meta.extraWhere ?? {}) },
        data: { ...timestampPatchFor(current, toStatus), ...data, status: toStatus },
      });

      if (count === 0) {
        // Either the status moved under us (re-check against fromStatuses on
        // the next pass) or extraWhere didn't match (a lost claim).
        if (meta.extraWhere) {
          const again = await tx.deployment.findUnique({ where: { id: deploymentId }, select: { status: true } });
          if (again?.status === current.status) return null;
        }
        continue;
      }

      await tx.deploymentStateTransition.create({
        data: {
          deploymentId,
          fromStatus: current.status,
          toStatus,
          reason: meta.reason,
          triggeredBy: meta.triggeredBy ?? 'build-engine',
          metadata: meta.metadata,
        },
      });

      const claimed = await tx.deployment.findUnique({ where: { id: deploymentId } });
      if (!claimed) return null;
      changedInTx.get(tx)?.push(claimed);
      if (meta.onClaimed) await meta.onClaimed(tx, claimed, current.status);
      eventId = await recordNotificationEvent(tx, claimed, current.status, toStatus);
      return claimed;
    }
    return null;
  };

  const changed: Deployment[] = [];
  const announced = (tx: Tx) => {
    changedInTx.set(tx, changed);
    return run(tx);
  };
  const result = await (meta.tx ? run(meta.tx) : prisma.$transaction(announced));
  changed.forEach(announceDeploymentChange);
  // Only a nudge, and not awaited. If it is lost (or the caller's own
  // transaction commits later than the job runs), the sweeper finds the row.
  if (eventId) enqueueDispatch(eventId);
  return result;
}

/**
 * The trigger's `RAISE EXCEPTION 'Invalid deployment status transition ...'`
 * (SQLSTATE P0001). Seeing it means the row is already somewhere the
 * transition can never apply to (typically a terminal status after a stop),
 * so retrying will never succeed — stream consumers ack it instead.
 */
export function isInvalidTransitionError(err: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = err;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const e = current as { message?: unknown; code?: unknown; meta?: { code?: unknown; message?: unknown }; cause?: unknown };
    const text = [e.message, e.meta?.message].filter((v) => typeof v === 'string').join(' ');
    if (text.includes('Invalid deployment status transition')) return true;
    if (e.code === 'P0001' || e.meta?.code === 'P0001') return true;
    current = e.cause;
  }
  return false;
}
