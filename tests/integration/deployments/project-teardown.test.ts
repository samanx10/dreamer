import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock, createBuildQueueMock } from '../../mocks/singletons.mock';
import { installDeploymentStore } from '../../mocks/deployment-store';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
const buildQueueMock = createBuildQueueMock();
const deploymentEngine = {
  stopBuildTask: vi.fn(),
  stopDynamicApp: vi.fn(),
  deployDynamicApp: vi.fn(),
  appImageExists: vi.fn(),
  removeAppImage: vi.fn(),
  removeProjectImages: vi.fn(),
};
const deleteS3Prefix = vi.fn();

vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));
vi.mock('@api/lib/queue', () => ({ buildQueue: buildQueueMock, BUILD_QUEUE_NAME: 'build-tasks' }));
vi.mock('@api/lib/s3-client', () => ({ deleteS3Prefix }));
vi.mock('@api/deployments/deployment-engine', async () => ({
  ...(await vi.importActual<typeof import('@api/deployments/deployment-engine')>('@api/deployments/deployment-engine')),
  deploymentEngine,
}));
vi.mock('@api/projects/project.service', () => ({ assertProjectOwnership: vi.fn() }));

const { teardownDeletedProject } = await import('@api/deployments/deployment.service');
const { env } = await import('@api/lib/env');

const META = { ipAddress: '203.0.113.10', userAgent: 'vitest' };
const PROJECT = { id: 'project-1', slug: 'demo-app', detectedDeploymentType: 'DYNAMIC' as const };
let store: ReturnType<typeof installDeploymentStore>;

beforeEach(() => {
  vi.clearAllMocks();
  store = installDeploymentStore(prismaMock);
  for (const fn of Object.values(deploymentEngine)) fn.mockResolvedValue(undefined);
  prismaMock.customDomain.findMany.mockResolvedValue([]);
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe('teardownDeletedProject', () => {
  it('stops in-flight builds and the live deployment, removes the app container and every image, marks outputs deleted, clears the pointer and the route cache', async () => {
    store.addProject({ id: PROJECT.id, slug: PROJECT.slug, activeDeploymentId: 'live' });
    store.addDeployment({ id: 'building', status: 'BUILDING', type: 'DYNAMIC', buildContainerId: 'build-1' });
    store.addDeployment({ id: 'live', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:live', appContainerName: 'dreamer-app-demo-app' });
    store.addDeployment({ id: 'ready', status: 'READY', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:ready' });

    await teardownDeletedProject(PROJECT, 'user-1', META);

    expect(deploymentEngine.stopBuildTask).toHaveBeenCalledWith('build-1');
    expect(store.get('building').status).toBe('STOPPED');
    expect(store.get('live').status).toBe('STOPPED');
    expect(deploymentEngine.stopDynamicApp).toHaveBeenCalledWith('dreamer-app-demo-app');
    expect(deploymentEngine.removeProjectImages).toHaveBeenCalledTimes(1);
    expect(deploymentEngine.removeProjectImages).toHaveBeenCalledWith('demo-app');
    for (const id of ['building', 'live', 'ready']) expect(store.get(id).outputDeletedAt).toBeInstanceOf(Date);
    expect(store.projects.get(PROJECT.id)!.activeDeploymentId).toBeNull();
    // The subdomain key the proxy caches under; other keys may be deleted
    // alongside it (see lib/route-cache.ts).
    expect(redisMock.del.mock.calls.flat()).toContain(`route:demo-app.${env.BASE_DOMAIN}`);
  });

  it('cancels a QUEUED build of a STATIC project without touching Docker', async () => {
    store.addProject({ id: PROJECT.id, slug: PROJECT.slug, activeDeploymentId: null });
    store.addDeployment({ id: 'queued', status: 'QUEUED' });

    await teardownDeletedProject({ ...PROJECT, detectedDeploymentType: 'STATIC' }, 'user-1', META);

    expect(store.get('queued').status).toBe('CANCELLED');
    expect(buildQueueMock.remove).toHaveBeenCalledWith('queued');
    expect(deploymentEngine.stopBuildTask).not.toHaveBeenCalled();
    expect(deploymentEngine.stopDynamicApp).not.toHaveBeenCalled();
    expect(deploymentEngine.removeProjectImages).not.toHaveBeenCalled();
  });

  it('removes the conventionally-named app container even when no RUNNING row was stopped', async () => {
    store.addProject({ id: PROJECT.id, slug: PROJECT.slug, activeDeploymentId: null });

    await teardownDeletedProject(PROJECT, 'user-1', META);

    expect(deploymentEngine.stopDynamicApp).toHaveBeenCalledWith('dreamer-app-demo-app');
  });

  it('is best effort: Docker and DB failures are logged, never thrown, and later steps still run', async () => {
    store.addProject({ id: PROJECT.id, slug: PROJECT.slug, activeDeploymentId: null });
    store.addDeployment({ id: 'building', status: 'BUILDING', type: 'DYNAMIC', buildContainerId: 'build-1' });
    deploymentEngine.stopBuildTask.mockRejectedValue(new Error('docker unreachable'));
    deploymentEngine.stopDynamicApp.mockRejectedValue(new Error('docker unreachable'));
    deploymentEngine.removeProjectImages.mockRejectedValue(new Error('image in use'));
    prismaMock.deploymentStateTransition.create.mockRejectedValue(new Error('db blip'));
    prismaMock.project.update.mockRejectedValue(new Error('db blip'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(teardownDeletedProject(PROJECT, 'user-1', META)).resolves.toBeUndefined();

    expect(deploymentEngine.stopDynamicApp).toHaveBeenCalled();
    expect(deploymentEngine.removeProjectImages).toHaveBeenCalled();
    expect(redisMock.del).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
