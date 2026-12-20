import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';
import { buildFakeProject } from '../../fixtures/build-fake-project';
import { buildFakePushPayload } from '../../fixtures/build-fake-webhook-payloads';

// The REAL github-webhook.service runs underneath the processor here, so the
// delivery claim and deploy lock are exercised exactly as in production —
// only its I/O edges (Prisma, Redis, deployment creation) are mocked.
const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
const createWebhookDeployment = vi.fn();
const hasActiveDeployment = vi.fn();

vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));
vi.mock('@api/deployments/deployment.service', () => ({ createWebhookDeployment, hasActiveDeployment }));

const { processGithubWebhookJob } = await import('@api/webhooks/webhook.processor');
import type { GithubWebhookJob } from '@api/webhooks/webhook.queue';

function job(overrides: Partial<GithubWebhookJob> = {}): GithubWebhookJob {
  const payload = buildFakePushPayload();
  return {
    deliveryId: 'delivery-1',
    event: 'push',
    payload,
    receivedAt: new Date().toISOString(),
    ...overrides,
  };
}

const uniqueViolation = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

beforeEach(() => {
  vi.clearAllMocks();
  hasActiveDeployment.mockResolvedValue(false);
  createWebhookDeployment.mockResolvedValue({ id: 'deployment-1' });
  prismaMock.webhookDelivery.create.mockResolvedValue({ id: 'delivery-row-1' });
  prismaMock.webhookDelivery.update.mockResolvedValue({});
  redisMock.set.mockResolvedValue('OK');
  redisMock.del.mockResolvedValue(1);
});

describe('processGithubWebhookJob', () => {
  it('looks up projects by repository and deploys a production-branch push', async () => {
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    prismaMock.project.findMany.mockResolvedValue([project]);
    const j = job();

    const result = await processGithubWebhookJob(j);

    expect(prismaMock.project.findMany).toHaveBeenCalledWith({
      where: { repositoryId: j.payload.repository.id, deletedAt: null },
    });
    expect(result.outcomes).toEqual([
      { projectId: project.id, deploymentTriggered: true, deploymentId: 'deployment-1' },
    ]);
    expect(prismaMock.webhookDelivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ githubDeliveryId: 'delivery-1', projectId: project.id }) })
    );
    // P0's per-project lock is still taken around the create.
    expect(redisMock.set).toHaveBeenCalledWith(`webhook:deploy-lock:${project.id}`, '1', 'PX', 30_000, 'NX');
  });

  it('no linked project: completes as a no-op (nothing claimed)', async () => {
    prismaMock.project.findMany.mockResolvedValue([]);
    const result = await processGithubWebhookJob(job());
    expect(result).toEqual({ projectCount: 0, outcomes: [] });
    expect(prismaMock.webhookDelivery.create).not.toHaveBeenCalled();
  });

  it('the claim happens exactly once per delivery: a second run of the same job (retry / redelivery) deploys nothing', async () => {
    prismaMock.project.findMany.mockResolvedValue([buildFakeProject()]);
    prismaMock.webhookDelivery.create.mockResolvedValueOnce({ id: 'delivery-row-1' }).mockRejectedValueOnce(uniqueViolation());

    const first = await processGithubWebhookJob(job());
    const second = await processGithubWebhookJob(job());

    expect(first.outcomes[0].deploymentTriggered).toBe(true);
    expect(second.outcomes[0]).toMatchObject({ deploymentTriggered: false, skipReason: 'Duplicate delivery (already processed)' });
    expect(createWebhookDeployment).toHaveBeenCalledTimes(1);
  });

  it('one project failing does not stop the others; the job then fails so BullMQ retries only what is left', async () => {
    const ok = buildFakeProject({ id: 'project-ok' });
    const broken = buildFakeProject({ id: 'project-broken' });
    prismaMock.project.findMany.mockResolvedValue([ok, broken]);
    prismaMock.webhookDelivery.create.mockImplementation(async ({ data }: { data: { projectId: string } }) => {
      if (data.projectId === 'project-broken') throw new Error('connection reset');
      return { id: `row-${data.projectId}` };
    });

    await expect(processGithubWebhookJob(job())).rejects.toBeInstanceOf(AggregateError);
    expect(createWebhookDeployment).toHaveBeenCalledTimes(1);
    expect(createWebhookDeployment).toHaveBeenCalledWith('project-ok', ok.userId, expect.anything(), expect.anything());

    // Retry: the already-claimed project is a duplicate, the broken one now succeeds.
    prismaMock.webhookDelivery.create.mockImplementation(async ({ data }: { data: { projectId: string } }) => {
      if (data.projectId === 'project-ok') throw uniqueViolation();
      return { id: `row-${data.projectId}` };
    });
    const retry = await processGithubWebhookJob(job());
    expect(retry.outcomes.find((o) => o.projectId === 'project-ok')?.skipReason).toBe('Duplicate delivery (already processed)');
    expect(retry.outcomes.find((o) => o.projectId === 'project-broken')?.deploymentTriggered).toBe(true);
    expect(createWebhookDeployment).toHaveBeenCalledTimes(2);
  });

  it('a project lookup failure throws (before any claim), so the job is retried', async () => {
    prismaMock.project.findMany.mockRejectedValue(new Error('db down'));
    await expect(processGithubWebhookJob(job())).rejects.toThrow('db down');
    expect(prismaMock.webhookDelivery.create).not.toHaveBeenCalled();
  });
});

describe('webhook worker flag', () => {
  it('RUN_WEBHOOK_WORKER_IN_API defaults to on and accepts the usual "off" spellings', async () => {
    vi.doMock('@api/lib/queue', () => ({ createQueueConnection: vi.fn() }));
    const { shouldRunWebhookWorkerInApi } = await import('@api/webhooks/webhook.worker');
    const prev = process.env.RUN_WEBHOOK_WORKER_IN_API;
    try {
      delete process.env.RUN_WEBHOOK_WORKER_IN_API;
      expect(shouldRunWebhookWorkerInApi()).toBe(true);
      for (const off of ['false', '0', 'no', 'off', 'FALSE']) {
        process.env.RUN_WEBHOOK_WORKER_IN_API = off;
        expect(shouldRunWebhookWorkerInApi()).toBe(false);
      }
      process.env.RUN_WEBHOOK_WORKER_IN_API = 'true';
      expect(shouldRunWebhookWorkerInApi()).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.RUN_WEBHOOK_WORKER_IN_API;
      else process.env.RUN_WEBHOOK_WORKER_IN_API = prev;
    }
  });
});
