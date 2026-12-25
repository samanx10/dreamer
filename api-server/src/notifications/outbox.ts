import type { Deployment, DeploymentStatus, NotificationEventType, Prisma } from '../generated/prisma/client';
import { logger } from '../lib/logger';

/**
 * The write side of notifications: one NotificationEvent row, inserted in the
 * SAME transaction as the deployment's status change (deployment-state.ts).
 * If the change commits, the event exists; if it rolls back, so does the event.
 * Everything slow (building the message, calling Slack) happens later, from
 * the row. See dispatch.ts.
 */

/** Statuses a build goes live from. READY -> RUNNING is a promote or rollback, not a finished deploy. */
const BUILT_FROM: DeploymentStatus[] = ['BUILDING', 'UPLOADING', 'STARTING'];

export function eventTypeFor(from: DeploymentStatus, to: DeploymentStatus): NotificationEventType | null {
  if (to === 'FAILED') return 'DEPLOYMENT_FAILED';
  if (to === 'RUNNING' && BUILT_FROM.includes(from)) return 'DEPLOYMENT_SUCCEEDED';
  return null;
}

/**
 * Records the event and returns its id, or null when the transition isn't
 * something to notify about. Never throws: the savepoint undoes only this
 * insert, so a failure here (say, the migration hasn't run yet) costs one
 * notification and never the deploy. Without it, Postgres would abort the
 * whole surrounding transaction.
 */
export async function recordNotificationEvent(
  tx: Prisma.TransactionClient,
  deployment: Deployment,
  from: DeploymentStatus,
  to: DeploymentStatus
): Promise<string | null> {
  const type = eventTypeFor(from, to);
  if (!type) return null;

  await tx.$executeRaw`SAVEPOINT notification_event`;
  try {
    const event = await tx.notificationEvent.create({
      data: { projectId: deployment.projectId, deploymentId: deployment.id, type },
      select: { id: true },
    });
    await tx.$executeRaw`RELEASE SAVEPOINT notification_event`;
    return event.id;
  } catch (err) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT notification_event`;
    logger.error('Could not record a notification event, the deployment is unaffected', { deploymentId: deployment.id, type, err });
    return null;
  }
}
