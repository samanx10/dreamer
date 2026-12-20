import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';
import { buildFakeProject } from '../../fixtures/build-fake-project';
import { buildFakePushPayload } from '../../fixtures/build-fake-webhook-payloads';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
const createWebhookDeployment = vi.fn();
const hasActiveDeployment = vi.fn();

vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));
vi.mock('@api/deployments/deployment.service', () => ({
  createWebhookDeployment,
  hasActiveDeployment,
}));

// Imported after the mocks above are registered so the module under test
// picks up the mocked prisma/deployment.service instead of the real ones.
const {
  findProjectsForPush,
  handlePushEvent,
} = await import('@api/webhooks/github-webhook.service');

beforeEach(() => {
  vi.clearAllMocks();
  hasActiveDeployment.mockResolvedValue(false);
  createWebhookDeployment.mockResolvedValue({ id: 'deployment-uuid-1' });
  prismaMock.webhookDelivery.create.mockResolvedValue({ id: 'delivery-row-1' });
  prismaMock.webhookDelivery.update.mockResolvedValue({});
  redisMock.set.mockResolvedValue('OK');
  redisMock.del.mockResolvedValue(1);
});

describe('findProjectsForPush', () => {
  it('looks projects up by repositoryId, scoped to non-deleted projects', async () => {
    prismaMock.project.findMany.mockResolvedValue([buildFakeProject()]);

    const result = await findProjectsForPush(555222);

    expect(prismaMock.project.findMany).toHaveBeenCalledWith({
      where: { repositoryId: 555222, deletedAt: null },
    });
    expect(result).toHaveLength(1);
  });
});

describe('handlePushEvent — webhook / auto-deploy feature ON', () => {
  it('triggers a deployment when auto-deploy is enabled and the push is to the production branch', async () => {
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcome = await handlePushEvent(project, payload, { githubDeliveryId: 'delivery-1' });

    expect(outcome.deploymentTriggered).toBe(true);
    expect(outcome.deploymentId).toBe('deployment-uuid-1');
    expect(outcome.skipReason).toBeUndefined();

    expect(createWebhookDeployment).toHaveBeenCalledWith(
      project.id,
      project.userId,
      { branch: 'main', commitHash: payload.after },
      { userAgent: 'GitHub-Webhook' }
    );
  });

  it('records the delivery with deploymentTriggered: true and the resulting deploymentId', async () => {
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    await handlePushEvent(project, payload, { githubDeliveryId: 'delivery-42' });

    // Claimed first (before any deploy decision), then the outcome is filled in.
    expect(prismaMock.webhookDelivery.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        projectId: project.id,
        githubDeliveryId: 'delivery-42',
        event: 'PUSH',
        branch: 'main',
        commitHash: payload.after,
        commitMessage: payload.head_commit?.message,
        deploymentTriggered: false,
        rawPayload: payload,
      }),
      select: { id: true },
    });
    expect(prismaMock.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: 'delivery-row-1' },
      data: { deploymentTriggered: true, deploymentId: 'deployment-uuid-1', skipReason: undefined },
    });
    expect(prismaMock.webhookDelivery.create.mock.invocationCallOrder[0]).toBeLessThan(
      createWebhookDeployment.mock.invocationCallOrder[0]
    );
  });

  it('strips the refs/heads/ prefix before comparing/recording the branch', async () => {
    const project = buildFakeProject({ defaultBranch: 'develop' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/develop' });

    const outcome = await handlePushEvent(project, payload, {});

    expect(outcome.deploymentTriggered).toBe(true);
    expect(prismaMock.webhookDelivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ branch: 'develop' }) })
    );
  });
});

describe('handlePushEvent — webhook / auto-deploy feature OFF', () => {
  it('does NOT trigger a deployment when autoDeployEnabled is false, even on the production branch', async () => {
    const project = buildFakeProject({ autoDeployEnabled: false, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcome = await handlePushEvent(project, payload, { githubDeliveryId: 'delivery-2' });

    expect(outcome.deploymentTriggered).toBe(false);
    expect(outcome.skipReason).toBe('Auto-deploy is disabled for this project');
    expect(outcome.deploymentId).toBeUndefined();
    expect(createWebhookDeployment).not.toHaveBeenCalled();
  });

  it('still records the delivery (for the "why didn\'t this deploy" audit trail) with deploymentTriggered: false', async () => {
    const project = buildFakeProject({ autoDeployEnabled: false });
    const payload = buildFakePushPayload();

    await handlePushEvent(project, payload, { githubDeliveryId: 'delivery-3' });

    expect(prismaMock.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: 'delivery-row-1' },
      data: {
        deploymentTriggered: false,
        deploymentId: undefined,
        skipReason: 'Auto-deploy is disabled for this project',
      },
    });
  });

  it('checking autoDeployEnabled happens before the branch check (disabled + wrong branch still reports the auto-deploy reason)', async () => {
    const project = buildFakeProject({ autoDeployEnabled: false, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/some-feature-branch' });

    const outcome = await handlePushEvent(project, payload, {});

    expect(outcome.skipReason).toBe('Auto-deploy is disabled for this project');
  });
});

describe('handlePushEvent — branch filtering', () => {
  it('skips a push to a non-production branch and reports which branch was expected', async () => {
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/feature/new-thing' });

    const outcome = await handlePushEvent(project, payload, {});

    expect(outcome.deploymentTriggered).toBe(false);
    expect(outcome.skipReason).toBe('Branch "feature/new-thing" is not the production branch ("main")');
    expect(createWebhookDeployment).not.toHaveBeenCalled();
  });
});

describe('handlePushEvent — branch deletion', () => {
  it('skips (does not deploy) when the push represents a branch deletion', async () => {
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main', deleted: true, head_commit: null });

    const outcome = await handlePushEvent(project, payload, {});

    expect(outcome.deploymentTriggered).toBe(false);
    expect(outcome.skipReason).toBe('Push was a branch deletion');
    expect(createWebhookDeployment).not.toHaveBeenCalled();
  });
});

describe('handlePushEvent — concurrency guard', () => {
  it('skips when a deployment for this project is already active, without calling createWebhookDeployment', async () => {
    hasActiveDeployment.mockResolvedValue(true);
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcome = await handlePushEvent(project, payload, {});

    expect(outcome.deploymentTriggered).toBe(false);
    expect(outcome.skipReason).toBe('A deployment for this project is already in progress');
    expect(createWebhookDeployment).not.toHaveBeenCalled();
  });
});

describe('handlePushEvent — enqueue failure', () => {
  it('never throws when createWebhookDeployment rejects — records the failure on the delivery instead', async () => {
    createWebhookDeployment.mockRejectedValue(new Error('Redis unavailable'));
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcome = await handlePushEvent(project, payload, {});

    expect(outcome.deploymentTriggered).toBe(false);
    expect(outcome.skipReason).toBe('Failed to start deployment: Redis unavailable');
    expect(prismaMock.webhookDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deploymentTriggered: false }) })
    );
  });
});

describe('handlePushEvent — delivery idempotency', () => {
  it('skips a redelivery of an already-processed X-GitHub-Delivery for the same project', async () => {
    prismaMock.webhookDelivery.create.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcome = await handlePushEvent(project, payload, { githubDeliveryId: 'delivery-1' });

    expect(outcome).toEqual({ deploymentTriggered: false, skipReason: 'Duplicate delivery (already processed)' });
    expect(hasActiveDeployment).not.toHaveBeenCalled();
    expect(createWebhookDeployment).not.toHaveBeenCalled();
    expect(prismaMock.webhookDelivery.update).not.toHaveBeenCalled();
  });

  it('rethrows any other error from the claim insert (GitHub will retry)', async () => {
    prismaMock.webhookDelivery.create.mockRejectedValue(new Error('connection reset'));
    const project = buildFakeProject();

    await expect(handlePushEvent(project, buildFakePushPayload(), { githubDeliveryId: 'd' })).rejects.toThrow('connection reset');
    expect(createWebhookDeployment).not.toHaveBeenCalled();
  });
});

describe('handlePushEvent — per-project deploy lock', () => {
  it('takes a short SET NX lock around the active-check + create, and releases it', async () => {
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });

    await handlePushEvent(project, buildFakePushPayload({ ref: 'refs/heads/main' }), {});

    expect(redisMock.set).toHaveBeenCalledWith(`webhook:deploy-lock:${project.id}`, '1', 'PX', 30_000, 'NX');
    expect(createWebhookDeployment).toHaveBeenCalledTimes(1);
    expect(redisMock.del).toHaveBeenCalledWith(`webhook:deploy-lock:${project.id}`);
  });

  it('skips when another delivery holds the lock for this project', async () => {
    redisMock.set.mockResolvedValue(null); // NX failed — key already exists
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });

    const outcome = await handlePushEvent(project, buildFakePushPayload({ ref: 'refs/heads/main' }), {});

    expect(outcome.skipReason).toBe('A deployment for this project is already being started');
    expect(hasActiveDeployment).not.toHaveBeenCalled();
    expect(createWebhookDeployment).not.toHaveBeenCalled();
    expect(redisMock.del).not.toHaveBeenCalled(); // never release someone else's lock
  });

  it('still deploys if Redis is unreachable for the lock (delivery-id claim remains the guard)', async () => {
    redisMock.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });

    const outcome = await handlePushEvent(project, buildFakePushPayload({ ref: 'refs/heads/main' }), {});

    expect(outcome.deploymentTriggered).toBe(true);
    expect(redisMock.del).not.toHaveBeenCalled();
  });

  it('two concurrent pushes create at most one deployment', async () => {
    // Simulate a real NX lock: the first caller gets it, the second doesn't.
    let held = false;
    redisMock.set.mockImplementation(async () => {
      if (held) return null;
      held = true;
      return 'OK';
    });
    redisMock.del.mockImplementation(async () => {
      held = false;
      return 1;
    });
    const project = buildFakeProject({ autoDeployEnabled: true, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcomes = await Promise.all([
      handlePushEvent(project, payload, { githubDeliveryId: 'a' }),
      handlePushEvent(project, payload, { githubDeliveryId: 'b' }),
    ]);

    expect(createWebhookDeployment).toHaveBeenCalledTimes(1);
    expect(outcomes.filter((o) => o.deploymentTriggered)).toHaveLength(1);
  });
});

describe('handlePushEvent — multiple matching projects', () => {
  it('evaluates every project independently when the same repo is imported into more than one project', async () => {
    const projectA = buildFakeProject({ id: 'project-a', autoDeployEnabled: true, defaultBranch: 'main' });
    const projectB = buildFakeProject({ id: 'project-b', autoDeployEnabled: false, defaultBranch: 'main' });
    const payload = buildFakePushPayload({ ref: 'refs/heads/main' });

    const outcomeA = await handlePushEvent(projectA, payload, {});
    const outcomeB = await handlePushEvent(projectB, payload, {});

    expect(outcomeA.deploymentTriggered).toBe(true);
    expect(outcomeB.deploymentTriggered).toBe(false);
    expect(createWebhookDeployment).toHaveBeenCalledTimes(1);
  });
});
