import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock, createBuildQueueMock } from '../../mocks/singletons.mock';
import { installDeploymentStore } from '../../mocks/deployment-store';
import { buildFakeProject } from '../../fixtures/build-fake-project';

// READY semantics, instant promote/rollback (STATIC pointer switch, DYNAMIC
// fast restore from the deployment's own image) vs rebuild, env snapshots.

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
const buildQueueMock = createBuildQueueMock();
const assertProjectOwnership = vi.fn();
const deploymentEngine = {
  stopBuildTask: vi.fn(),
  stopDynamicApp: vi.fn(),
  deployDynamicApp: vi.fn(),
  appImageExists: vi.fn(),
  removeAppImage: vi.fn(),
  removeProjectImages: vi.fn(),
};

vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));
vi.mock('@api/lib/queue', () => ({ buildQueue: buildQueueMock, BUILD_QUEUE_NAME: 'build-tasks' }));
vi.mock('@api/lib/s3-client', () => ({ deleteS3Prefix: vi.fn() }));
vi.mock('@api/deployments/deployment-engine', async () => ({
  ...(await vi.importActual<typeof import('@api/deployments/deployment-engine')>('@api/deployments/deployment-engine')),
  deploymentEngine,
}));
vi.mock('@api/projects/project.service', () => ({ assertProjectOwnership }));

const service = await import('@api/deployments/deployment.service');
const { encryptForColumn } = await import('@api/lib/crypto');
const { env } = await import('@api/lib/env');

const META = { ipAddress: '203.0.113.10', userAgent: 'vitest' };
const HANDLE = {
  appContainerId: 'container-restored',
  appContainerName: 'dreamer-app-demo-app',
  appUrl: 'http://dreamer-app-demo-app:3000',
};
let store: ReturnType<typeof installDeploymentStore>;

beforeEach(() => {
  vi.clearAllMocks();
  store = installDeploymentStore(prismaMock);
  prismaMock.customDomain.findMany.mockResolvedValue([]);
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.envVariable.findMany.mockResolvedValue([]);
  prismaMock.deploymentEnvSnapshot.findMany.mockResolvedValue([]);
  redisMock.set.mockResolvedValue('OK');
  for (const fn of Object.values(deploymentEngine)) fn.mockResolvedValue(undefined);
  deploymentEngine.deployDynamicApp.mockResolvedValue(HANDLE);
  deploymentEngine.appImageExists.mockResolvedValue(true);
});

function setupStaticHistory() {
  store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'new' });
  store.addDeployment({ id: 'new', status: 'RUNNING', outputPrefix: '__outputs/demo-app/new/', deployedAt: new Date() });
  store.addDeployment({ id: 'old', status: 'READY', outputPrefix: '__outputs/demo-app/old/', deployedAt: new Date() });
}

function setupDynamicHistory() {
  store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'new' });
  store.addDeployment({ id: 'new', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:new' });
  store.addDeployment({ id: 'old', status: 'READY', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:old' });
}

describe('going live demotes the previous current deployment', () => {
  it('UPLOADING -> RUNNING repoints the project and moves the old RUNNING row to READY, in one transaction', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'prev' });
    store.addDeployment({ id: 'prev', status: 'RUNNING' });
    store.addDeployment({ id: 'dep', status: 'UPLOADING' });

    const live = await service.transitionDeploymentStatus('dep', 'RUNNING', { url: 'https://demo-app.example' });

    expect(live?.status).toBe('RUNNING');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('dep');
    expect(store.get('prev').status).toBe('READY');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(store.transitions).toContainEqual(expect.objectContaining({ deploymentId: 'prev', fromStatus: 'RUNNING', toStatus: 'READY' }));
    expect(redisMock.publish).toHaveBeenCalledWith('route-invalidate', expect.any(String));
  });
});

describe('rollbackDeployment', () => {
  it('INSTANT for a READY STATIC deployment: pointer switch, no build, route cache cleared under the hostname key', async () => {
    setupStaticHistory();
    const result = await service.rollbackDeployment('old', 'user-1', META);

    expect(result.mode).toBe('instant');
    expect(result.deployment.status).toBe('RUNNING');
    expect(store.get('new').status).toBe('READY');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('old');
    expect(store.get('old').promotedAt).toBeInstanceOf(Date);
    expect(buildQueueMock.add).not.toHaveBeenCalled();
    expect(redisMock.del).toHaveBeenCalledWith(`route:demo-app.${env.BASE_DOMAIN}`.toLowerCase(), 'route:demo-app');
    expect(redisMock.publish).toHaveBeenCalledWith('route-invalidate', JSON.stringify({ hosts: [`demo-app.${env.BASE_DOMAIN}`] }));
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
  });

  it('INSTANT for DYNAMIC: fast restore — the app container is swapped to the target\'s own image, no build', async () => {
    setupDynamicHistory();
    const snapshot = encryptForColumn('old-env');
    prismaMock.deploymentEnvSnapshot.findMany.mockImplementation(async ({ where }: { where: { deploymentId: string } }) =>
      where.deploymentId === 'old' ? [{ key: 'API_URL', value: snapshot.value, iv: snapshot.iv }] : []
    );

    const result = await service.rollbackDeployment('old', 'user-1', META);

    expect(result.mode).toBe('instant');
    expect(deploymentEngine.deployDynamicApp).toHaveBeenCalledWith(
      {
        deploymentId: 'old',
        projectSlug: 'demo-app',
        imageUri: 'dreamer-app-demo-app:old',
        userEnvVars: [{ name: 'API_URL', value: 'old-env' }],
      },
      {}
    );
    expect(store.get('old')).toMatchObject({ status: 'RUNNING', appContainerId: 'container-restored', appUrl: HANDLE.appUrl });
    expect(store.get('new').status).toBe('READY');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('old');
    expect(buildQueueMock.add).not.toHaveBeenCalled();
  });

  it('REBUILD for a DYNAMIC image that was removed outside Dreamer, marking its output gone', async () => {
    setupDynamicHistory();
    deploymentEngine.appImageExists.mockResolvedValue(false);
    assertProjectOwnership.mockResolvedValue(buildFakeProject({ id: 'project-1', slug: 'demo-app', defaultBranch: 'main' }));
    prismaMock.deployment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      store.addDeployment({ ...data, status: 'QUEUED' })
    );

    const result = await service.rollbackDeployment('old', 'user-1', META);

    expect(result.mode).toBe('rebuild');
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
    expect(store.get('old').outputDeletedAt).toBeInstanceOf(Date);
  });

  it('a legacy DYNAMIC row (shared per-project image tag) is rebuild-only', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'new' });
    store.addDeployment({ id: 'new', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:new' });
    store.addDeployment({ id: 'old', status: 'READY', type: 'DYNAMIC', imageUri: 'dreamer-app:demo-app' });
    assertProjectOwnership.mockResolvedValue(buildFakeProject({ id: 'project-1', slug: 'demo-app', defaultBranch: 'main' }));
    prismaMock.deployment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      store.addDeployment({ ...data, status: 'QUEUED' })
    );

    const result = await service.rollbackDeployment('old', 'user-1', META);

    expect(result.mode).toBe('rebuild');
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
  });

  it('the current RUNNING deployment is an instant no-op', async () => {
    setupStaticHistory();
    const result = await service.rollbackDeployment('new', 'user-1', META);
    expect(result.mode).toBe('instant');
    expect(store.get('new').status).toBe('RUNNING');
    expect(store.transitions).toHaveLength(0);
  });

  it('REBUILD when retention deleted the output, using the target\'s env snapshot', async () => {
    setupStaticHistory();
    store.get('old').outputDeletedAt = new Date();
    assertProjectOwnership.mockResolvedValue(buildFakeProject({ id: 'project-1', slug: 'demo-app', defaultBranch: 'main' }));
    const snapshot = encryptForColumn('from-the-old-build');
    prismaMock.deploymentEnvSnapshot.findMany.mockImplementation(async ({ where }: { where: { deploymentId: string } }) =>
      where.deploymentId === 'old' ? [{ key: 'API_URL', value: snapshot.value, iv: snapshot.iv }] : []
    );
    prismaMock.envVariable.findMany.mockResolvedValue([]);
    prismaMock.deployment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      store.addDeployment({ ...data, status: 'QUEUED' })
    );

    const result = await service.rollbackDeployment('old', 'user-1', META);

    expect(result.mode).toBe('rebuild');
    expect(result.deployment.triggeredBy).toBe('rollback');
    expect(buildQueueMock.add).toHaveBeenCalledWith(
      'launch-build',
      expect.objectContaining({
        commitHash: 'abc1234def5678',
        userEnvVars: [{ name: 'API_URL', value: 'from-the-old-build' }],
        outputPrefix: expect.stringMatching(/^__outputs\/demo-app\/[0-9a-f-]{36}\/$/),
      }),
      expect.anything()
    );
    // The rebuild's own snapshot is written, re-encrypted.
    const snapshotWrite = prismaMock.deploymentEnvSnapshot.createMany.mock.calls[0]![0] as { data: Array<Record<string, string>> };
    expect(snapshotWrite.data).toHaveLength(1);
    expect(snapshotWrite.data[0]!.key).toBe('API_URL');
    expect(snapshotWrite.data[0]!.value).not.toContain('from-the-old-build');
  });

  it('REBUILD for a STOPPED deployment', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: null });
    store.addDeployment({ id: 'old', status: 'STOPPED', outputPrefix: '__outputs/demo-app/old/' });
    assertProjectOwnership.mockResolvedValue(buildFakeProject({ id: 'project-1', slug: 'demo-app' }));
    prismaMock.deployment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      store.addDeployment({ ...data, status: 'QUEUED' })
    );
    const result = await service.rollbackDeployment('old', 'user-1', META);
    expect(result.mode).toBe('rebuild');
  });
});

describe('promoteDeployment', () => {
  it('switches to a newer READY deployment', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'old' });
    store.addDeployment({ id: 'old', status: 'RUNNING' });
    store.addDeployment({ id: 'newer', status: 'READY' });
    const result = await service.promoteDeployment('newer', 'user-1', META);
    expect(result).toMatchObject({ mode: 'instant', deployment: { id: 'newer', status: 'RUNNING' } });
    expect(store.get('old').status).toBe('READY');
  });

  it('refuses a deployment whose output was deleted', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'old' });
    store.addDeployment({ id: 'old', status: 'RUNNING' });
    store.addDeployment({ id: 'gone', status: 'READY', outputDeletedAt: new Date() });
    await expect(service.promoteDeployment('gone', 'user-1', META)).rejects.toMatchObject({ code: 'DEPLOYMENT_NOT_PROMOTABLE' });
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('old');
  });

  it('refuses a DYNAMIC deployment whose image is gone, and marks it so', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'old' });
    store.addDeployment({ id: 'old', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:old' });
    store.addDeployment({ id: 'newer', status: 'READY', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:newer' });
    deploymentEngine.appImageExists.mockResolvedValue(false);

    await expect(service.promoteDeployment('newer', 'user-1', META)).rejects.toMatchObject({ code: 'DEPLOYMENT_NOT_PROMOTABLE' });
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
    expect(store.get('newer').outputDeletedAt).toBeInstanceOf(Date);
  });

  it('puts the previous image back when the database switch loses a race', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: 'old' });
    store.addDeployment({ id: 'old', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:old' });
    store.addDeployment({ id: 'newer', status: 'READY', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:newer' });
    // Someone stops the target while its container is being swapped in.
    deploymentEngine.deployDynamicApp.mockImplementationOnce(async () => {
      store.get('newer').status = 'STOPPED';
      return HANDLE;
    });

    await expect(service.promoteDeployment('newer', 'user-1', META)).rejects.toMatchObject({ code: 'DEPLOYMENT_NOT_PROMOTABLE' });
    expect(deploymentEngine.deployDynamicApp).toHaveBeenLastCalledWith(
      expect.objectContaining({ deploymentId: 'old', imageUri: 'dreamer-app-demo-app:old' }),
      {}
    );
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('old');
  });

  it('a busy switch lock answers 409 instead of interleaving two container swaps', async () => {
    setupDynamicHistory();
    redisMock.set.mockResolvedValue(null); // someone else holds deploy:switch-lock:project-1
    vi.useFakeTimers();
    try {
      const pending = service.promoteDeployment('old', 'user-1', META);
      const assertion = expect(pending).rejects.toMatchObject({ code: 'DEPLOYMENT_SWITCH_IN_PROGRESS' });
      await vi.advanceTimersByTimeAsync(11_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
  });
});

describe('env snapshot', () => {
  it('createDeployment writes the resolved env encrypted, and sets the per-deployment outputPrefix', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app' });
    assertProjectOwnership.mockResolvedValue(buildFakeProject({ id: 'project-1', slug: 'demo-app', detectedDeploymentType: 'STATIC' }));
    const secret = encryptForColumn('s3cr3t');
    prismaMock.envVariable.findMany.mockResolvedValue([{ key: 'TOKEN', value: secret.value, iv: secret.iv }]);
    prismaMock.deployment.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      store.addDeployment({ ...data, status: 'QUEUED' })
    );

    const created = await service.createDeployment('project-1', 'user-1', {}, META);

    expect(store.get(created.id).outputPrefix).toBe(`__outputs/demo-app/${created.id}/`);
    const write = prismaMock.deploymentEnvSnapshot.createMany.mock.calls[0]![0] as { data: Array<Record<string, string>> };
    expect(write.data[0]).toMatchObject({ deploymentId: created.id, key: 'TOKEN' });

    // ...and reads back to the plaintext.
    prismaMock.deploymentEnvSnapshot.findMany.mockResolvedValue(write.data);
    await expect(service.readEnvSnapshot(created.id)).resolves.toEqual([{ name: 'TOKEN', value: 's3cr3t' }]);
  });

  it('readEnvSnapshot returns null when a deployment has none (legacy rows)', async () => {
    await expect(service.readEnvSnapshot('legacy')).resolves.toBeNull();
  });
});

describe('pinning', () => {
  it('PATCH isPinned updates the row', async () => {
    store.addProject({ id: 'project-1', slug: 'demo-app' });
    store.addDeployment({ id: 'dep', status: 'READY' });
    const result = await service.updateDeploymentSettings('dep', 'user-1', { isPinned: true }, META);
    expect(result.isPinned).toBe(true);
    expect(store.get('dep').isPinned).toBe(true);
  });
});
