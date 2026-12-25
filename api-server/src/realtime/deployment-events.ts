import type { Deployment, DeploymentStatus } from '../generated/prisma/client';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { KeyedSerialQueue } from './keyed-queue';
import { publishUserEvent } from './user-events';

/**
 * Tells the owner's open pages that a deployment was created or changed status,
 * however it was started. It goes to the user's room in every API process, unlike
 * the `status` event log-relay.ts emits, which only reaches sockets of the one
 * process that read the stream entry.
 */
export const DEPLOYMENT_EVENT = 'deployment';

/** Says what to refetch. Not a record to render. */
export interface DeploymentChange {
  projectId: string;
  deploymentId: string;
  status: DeploymentStatus;
  url: string | null;
  /** 'manual' | 'webhook' | 'rollback' | 'api' */
  triggeredBy: string | null;
}

// One deployment's events are published in the order they happened.
const publishQueue = new KeyedSerialQueue();

/** Call after the change is committed. Returns at once and never throws, so it can't slow or fail a deploy. */
export function announceDeploymentChange(
  deployment: Pick<Deployment, 'id' | 'projectId' | 'status' | 'url' | 'triggeredBy'>
): void {
  const change: DeploymentChange = {
    projectId: deployment.projectId,
    deploymentId: deployment.id,
    status: deployment.status,
    url: deployment.url,
    triggeredBy: deployment.triggeredBy,
  };
  void publishQueue
    .run(change.deploymentId, async () => {
      const project = await prisma.project.findUnique({ where: { id: change.projectId }, select: { userId: true } });
      if (project) publishUserEvent(project.userId, DEPLOYMENT_EVENT, change);
    })
    .catch((err) => logger.warn('Failed to announce a deployment change', { deploymentId: change.deploymentId, err }));
}
