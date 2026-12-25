import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installDeploymentStore } from '../../mocks/deployment-store';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';

let prismaMock: PrismaMock;
const enqueueDispatch = vi.fn();
const enqueueDelivery = vi.fn();
const post = vi.fn();

vi.mock('@api/lib/prisma', () => ({
  get prisma() {
    return prismaMock;
  },
}));
vi.mock('@api/lib/redis', () => ({ redis: createRedisMock(), createResilientRedisClient: vi.fn() }));
vi.mock('@api/notifications/notification.queue', () => ({
  enqueueDispatch: (...a: unknown[]) => enqueueDispatch(...a),
  enqueueDelivery: (...a: unknown[]) => enqueueDelivery(...a),
}));
vi.mock('@api/notifications/outbound-http', async (original) => ({ ...(await original<object>()), post: (...a: unknown[]) => post(...a) }));

const { claimTransition } = await import('@api/deployments/deployment-state');
const { MAX_ATTEMPTS, processDelivery, RETRY_DELAYS_MS } = await import('@api/notifications/delivery');
const { encryptForStorage } = await import('@api/lib/crypto');

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock = createPrismaMock();
});

describe('outbox', () => {
  it('records a failure with the status change, and nudges the queue after it', async () => {
    const store = installDeploymentStore(prismaMock);
    store.addDeployment({ status: 'BUILDING' });
    await claimTransition('dep', ['BUILDING'], 'FAILED');
    expect(prismaMock.notificationEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { projectId: 'project-1', deploymentId: 'dep', type: 'DEPLOYMENT_FAILED' } })
    );
    expect(enqueueDispatch).toHaveBeenCalledExactlyOnceWith('event-1');
  });

  it('records nothing for a lost claim, a build step, a promote or a stop', async () => {
    const store = installDeploymentStore(prismaMock);
    store.addDeployment({ id: 'lost', status: 'FAILED' });
    store.addDeployment({ id: 'step', status: 'LAUNCHING' });
    store.addDeployment({ id: 'promote', status: 'READY' });
    store.addDeployment({ id: 'stop', status: 'BUILDING' });
    await claimTransition('lost', ['BUILDING'], 'FAILED');
    await claimTransition('step', ['LAUNCHING'], 'BUILDING');
    await claimTransition('promote', ['READY'], 'RUNNING');
    await claimTransition('stop', ['BUILDING'], 'STOPPED');
    expect(prismaMock.notificationEvent.create).not.toHaveBeenCalled();
    expect(enqueueDispatch).not.toHaveBeenCalled();
  });

  it('a failed insert is rolled back to the savepoint and the deploy goes on', async () => {
    const store = installDeploymentStore(prismaMock);
    store.addDeployment({ status: 'UPLOADING' });
    prismaMock.notificationEvent.create.mockRejectedValue(new Error('relation does not exist'));
    expect((await claimTransition('dep', ['UPLOADING'], 'RUNNING'))?.status).toBe('RUNNING');
    const statements = prismaMock.$executeRaw.mock.calls.map(([sql]) => (sql as string[])[0]);
    expect(statements).toEqual(['SAVEPOINT notification_event', 'ROLLBACK TO SAVEPOINT notification_event']);
    expect(enqueueDispatch).not.toHaveBeenCalled();
  });
});

describe('processDelivery', () => {
  const load = (over: object = {}, channel: object = {}) =>
    prismaMock.notificationDelivery.findUnique.mockResolvedValue({
      id: 'del',
      attemptCount: 1,
      roundAttempts: 1,
      event: { type: 'DEPLOYMENT_SUCCEEDED', payload: { event: 'deployment.succeeded' } },
      channel: {
        type: 'WEBHOOK',
        enabled: true,
        targetEncrypted: encryptForStorage('https://hook.example/x'),
        secretEncrypted: encryptForStorage('whsec_test'),
        project: { deletedAt: null },
        ...channel,
      },
      ...over,
    });
  /** The second updateMany is the outcome; the first is the claim. */
  const outcome = () => prismaMock.notificationDelivery.updateMany.mock.calls[1]![0].data;
  const answer = (status: number, retryAfterMs: number | null = null) => post.mockResolvedValue({ status, body: '', retryAfterMs });

  it('does nothing without the claim', async () => {
    prismaMock.notificationDelivery.updateMany.mockResolvedValue({ count: 0 });
    await processDelivery('del');
    expect(post).not.toHaveBeenCalled();
  });

  it.each([200, 204])('%i is delivered', async (status) => {
    load();
    answer(status);
    await processDelivery('del');
    expect(outcome().status).toBe('DELIVERED');
    expect(enqueueDelivery).not.toHaveBeenCalled();
  });

  it.each([500, 503, 408, 429])('%i is retried after the first delay', async (status) => {
    load();
    answer(status);
    await processDelivery('del');
    expect(outcome().status).toBe('PENDING');
    const delay = enqueueDelivery.mock.calls[0]![2];
    expect(delay).toBeGreaterThanOrEqual(RETRY_DELAYS_MS[0]!);
    expect(delay).toBeLessThanOrEqual(RETRY_DELAYS_MS[0]! * 1.1);
  });

  it.each([301, 400, 401, 404, 410])('%i fails at once', async (status) => {
    load();
    answer(status);
    await processDelivery('del');
    expect(outcome().status).toBe('FAILED');
  });

  it('waits as long as Retry-After asks, up to an hour', async () => {
    load();
    answer(429, 90_000);
    await processDelivery('del');
    expect(enqueueDelivery.mock.calls[0]![2]).toBe(90_000);
    vi.clearAllMocks();
    answer(429, 86_400_000);
    await processDelivery('del');
    expect(enqueueDelivery.mock.calls[0]![2]).toBe(3_600_000);
  });

  it('gives up on the last attempt', async () => {
    load({ attemptCount: MAX_ATTEMPTS, roundAttempts: MAX_ATTEMPTS });
    answer(500);
    await processDelivery('del');
    expect(outcome().status).toBe('FAILED');
  });

  it("doesn't send for a channel turned off since, or a deleted project", async () => {
    load({}, { enabled: false });
    await processDelivery('del');
    load({}, { project: { deletedAt: new Date(), user: {} } });
    await processDelivery('del');
    expect(post).not.toHaveBeenCalled();
  });
});
