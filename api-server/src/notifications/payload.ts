import type { Deployment, NotificationEvent, NotificationEventType, Project } from '../generated/prisma/client';
import { decryptFromColumn } from '../lib/crypto';
import { env } from '../lib/env';
import { prisma } from '../lib/prisma';
import { SUMMARY_LOG_LINES, summarizeFailure } from './failure-summary';
import type { NotificationEventName, NotificationPayload } from './notification.types';

const EVENT_NAMES: Record<NotificationEventType, NotificationEventName> = {
  DEPLOYMENT_SUCCEEDED: 'deployment.succeeded',
  DEPLOYMENT_FAILED: 'deployment.failed',
  TEST: 'test',
};

export function eventName(type: NotificationEventType): NotificationEventName {
  return EVENT_NAMES[type];
}

const MAX_COMMIT_MESSAGE = 200;

/** The subject line, bounded. */
function subjectOf(message: string | null): string | null {
  const line = message?.split('\n')[0]?.trim();
  if (!line) return null;
  return line.length > MAX_COMMIT_MESSAGE ? `${line.slice(0, MAX_COMMIT_MESSAGE - 1)}…` : line;
}

async function failureSummary(deployment: Deployment): Promise<string> {
  const [logs, snapshot] = await Promise.all([
    prisma.deploymentLog.findMany({
      where: { deploymentId: deployment.id },
      orderBy: { sequence: 'desc' },
      take: SUMMARY_LOG_LINES,
      select: { message: true },
    }),
    // The values this build actually ran with, so none can slip into the sentence.
    prisma.deploymentEnvSnapshot.findMany({ where: { deploymentId: deployment.id }, select: { value: true, iv: true } }),
  ]);
  return summarizeFailure(deployment, logs.reverse().map((l) => l.message), snapshot.map(decryptFromColumn));
}

export function testPayload(event: Pick<NotificationEvent, 'id' | 'createdAt'>, project: Project): NotificationPayload {
  return {
    id: event.id,
    event: 'test',
    createdAt: event.createdAt.toISOString(),
    project: { id: project.id, name: project.name, slug: project.slug, url: `${env.FRONTEND_URL}/project/${project.id}` },
    deployment: null,
  };
}

export async function deploymentPayload(event: NotificationEvent, project: Project, deployment: Deployment): Promise<NotificationPayload> {
  const failed = event.type === 'DEPLOYMENT_FAILED';
  return {
    ...testPayload(event, project),
    event: eventName(event.type),
    deployment: {
      id: deployment.id,
      slug: deployment.slug,
      environment: deployment.environment.toLowerCase(),
      triggeredBy: deployment.triggeredBy,
      branch: deployment.branch,
      commit: deployment.commitHash
        ? { hash: deployment.commitHash, message: subjectOf(deployment.commitMessage), author: deployment.commitAuthor }
        : null,
      url: failed ? null : deployment.url,
      logsUrl: `${env.FRONTEND_URL}/project/${project.id}/deployments/${deployment.id}`,
      buildDurationMs: deployment.buildDurationMs,
      failure: failed ? { code: deployment.errorCode, step: deployment.errorStep, summary: await failureSummary(deployment) } : null,
    },
  };
}
