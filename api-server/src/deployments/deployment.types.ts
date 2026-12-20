import { z } from 'zod';
import { branchNameSchema } from '../lib/git-refs';
import type { Deployment, DeploymentLog, DeploymentStateTransition } from '../generated/prisma/client';

export const createDeploymentSchema = z.object({
  params: z.object({ projectId: z.uuid() }),
  body: z.object({
    branch: branchNameSchema.optional(),
  }),
});

// Must list every DeploymentStatus the API can return (the list filter).
const DEPLOYMENT_STATUS_VALUES = [
  'QUEUED', 'LAUNCHING', 'BUILDING', 'UPLOADING', 'STARTING', 'RUNNING', 'READY',
  'SLEEPING', 'WAKING', 'STOPPED', 'FAILED', 'CANCELLED', 'ERROR',
] as const;

export const listDeploymentsQuerySchema = z.object({
  params: z.object({ projectId: z.uuid() }),
  query: z.object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    branch: z.string().trim().min(1).optional(),
    status: z.enum(DEPLOYMENT_STATUS_VALUES).optional(),
    environment: z.enum(['PRODUCTION', 'PREVIEW']).optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
  }),
});

export const deploymentIdParamSchema = z.object({
  params: z.object({ deploymentId: z.uuid() }),
});

export const updateDeploymentSchema = z.object({
  params: z.object({ deploymentId: z.uuid() }),
  body: z.object({
    isPinned: z.boolean(),
  }),
});

export const listDeploymentLogsSchema = z.object({
  params: z.object({ deploymentId: z.uuid() }),
  query: z.object({
    after: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(1000).default(500),
  }),
});

export type CreateDeploymentInput = z.infer<typeof createDeploymentSchema>['body'];
export type ListDeploymentsQuery = z.infer<typeof listDeploymentsQuerySchema>['query'];
export type UpdateDeploymentInput = z.infer<typeof updateDeploymentSchema>['body'];

/**
 * How POST /rollback was carried out:
 *   instant — the target's output still existed; the live pointer was switched, nothing was built
 *   rebuild — the target's commit is being rebuilt as a new deployment (it starts QUEUED)
 * POST /promote is always instant.
 */
export type RollbackMode = 'instant' | 'rebuild';

export interface PublicDeployment {
  id: string;
  projectId: string;
  slug: string;
  status: Deployment['status'];
  type: Deployment['type'];
  framework: Deployment['framework'];
  environment: Deployment['environment'];
  branch: string;
  commitHash: string | null;
  commitMessage: string | null;
  commitAuthor: string | null;
  deployedById: string | null;
  url: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  errorStep: string | null;
  buildDurationMs: number | null;
  uploadedFileCount: number | null;
  imageSizeBytes: number | null;
  triggeredBy: string;
  queuedAt: Date;
  buildStartedAt: Date | null;
  buildFinishedAt: Date | null;
  deployedAt: Date | null;
  stoppedAt: Date | null;
  createdAt: Date;
  /** Retention never deletes a pinned deployment's output. */
  isPinned: boolean;
  /** Set once retention deleted this deployment's output; it can then only be rebuilt. */
  outputDeletedAt: Date | null;
  /** Last time promote/rollback made this deployment current. */
  promotedAt: Date | null;
  /** true when POST /rollback (or /promote for a READY row) would switch to this deployment without a rebuild. */
  instantRollbackAvailable: boolean;
}

export interface PublicStateTransition {
  id: string;
  fromStatus: DeploymentStateTransition['fromStatus'];
  toStatus: DeploymentStateTransition['toStatus'];
  reason: string | null;
  createdAt: Date;
}

export interface PublicLogLine {
  id: string;
  level: DeploymentLog['level'];
  message: string;
  sequence: number;
  source: string | null;
  timestamp: Date;
}

export interface DeploymentDetail extends PublicDeployment {
  stateTransitions: PublicStateTransition[];
}
