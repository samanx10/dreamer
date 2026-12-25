import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock, createBuildQueueMock } from '../../mocks/singletons.mock';
import { installDeploymentStore } from '../../mocks/deployment-store';

// Every status write is a conditional claim; stop is race-free in every
// status; handleImageReady never leaves a stopped build's container serving.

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

const { stopDeployment, handleImageReady, transitionDeploymentStatus } = await import('@api/deployments/deployment.service');

const META = { ipAddress: '203.0.113.10', userAgent: 'vitest' };
const IMAGE = 'dreamer-app-demo-app:dep';
const HANDLE = {
  appContainerId: 'container-new',
  appContainerName: 'dreamer-app-demo-app',
  appUrl: 'http://dreamer-app-demo-app:3000',
};
let store: ReturnType<typeof installDeploymentStore>;

beforeEach(() => {
  vi.clearAllMocks();
  store = installDeploymentStore(prismaMock);
  prismaMock.deploymentStateTransition.findFirst.mockResolvedValue({ createdAt: new Date() });
  store.addProject({ id: 'project-1', slug: 'demo-app', activeDeploymentId: null });
  prismaMock.customDomain.findMany.mockResolvedValue([]);
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.deploymentEnvSnapshot.findMany.mockResolvedValue([]);
  prismaMock.envVariable.findMany.mockResolvedValue([]);
  redisMock.set.mockResolvedValue('OK');
  for (const fn of Object.values(deploymentEngine)) fn.mockResolvedValue(undefined);
  deploymentEngine.deployDynamicApp.mockResolvedValue(HANDLE);
  deploymentEngine.appImageExists.mockResolvedValue(true);
});

describe('stopDeployment in each status', () => {
  it('QUEUED: claims QUEUED -> CANCELLED and removes the job', async () => {
    store.addDeployment({ id: 'dep', status: 'QUEUED' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('CANCELLED');
    expect(buildQueueMock.remove).toHaveBeenCalledWith('dep');
    expect(store.transitions).toContainEqual(expect.objectContaining({ fromStatus: 'QUEUED', toStatus: 'CANCELLED' }));
  });

  it('QUEUED, but the worker claims LAUNCHING first: falls through and flags the cancel', async () => {
    store.addDeployment({ id: 'dep', status: 'QUEUED' });
    store.raceBeforeNextUpdate(() => (store.get('dep').status = 'LAUNCHING'));
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('LAUNCHING');
    expect(store.get('dep').cancelRequested).toBe(true);
    expect(buildQueueMock.remove).not.toHaveBeenCalled();
  });

  it('LAUNCHING without a build container yet: only flags cancelRequested (build.worker finishes it)', async () => {
    store.addDeployment({ id: 'dep', status: 'LAUNCHING' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('LAUNCHING');
    expect(store.get('dep').cancelRequested).toBe(true);
    expect(deploymentEngine.stopBuildTask).not.toHaveBeenCalled();
  });

  it('LAUNCHING abandoned by a dead worker: finishes CANCELLED', async () => {
    store.addDeployment({ id: 'dep', status: 'LAUNCHING' });
    prismaMock.deploymentStateTransition.findFirst.mockResolvedValueOnce({ createdAt: new Date(Date.now() - 16 * 60_000) });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('CANCELLED');
    expect(store.get('dep').cancelRequested).toBe(true);
  });

  it('LAUNCHING with a build container already written: removes it and finishes STOPPED', async () => {
    store.addDeployment({ id: 'dep', status: 'LAUNCHING', buildContainerId: 'build-1' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(deploymentEngine.stopBuildTask).toHaveBeenCalledWith('build-1');
    expect(result.status).toBe('STOPPED');
  });

  it('LAUNCHING that moved to BUILDING before the flag landed: the conditional flag write misses and it is stopped as BUILDING', async () => {
    store.addDeployment({ id: 'dep', status: 'LAUNCHING', buildContainerId: 'build-1' });
    store.raceBeforeNextUpdate(() => (store.get('dep').status = 'BUILDING'));
    const result = await stopDeployment('dep', 'user-1', META);
    expect(store.get('dep').cancelRequested).toBe(false);
    expect(result.status).toBe('STOPPED');
    expect(store.transitions).toContainEqual(expect.objectContaining({ fromStatus: 'BUILDING', toStatus: 'STOPPED' }));
  });

  it('BUILDING: removes the build container then BUILDING -> STOPPED', async () => {
    store.addDeployment({ id: 'dep', status: 'BUILDING', buildContainerId: 'build-1' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(deploymentEngine.stopBuildTask).toHaveBeenCalledWith('build-1');
    expect(result.status).toBe('STOPPED');
  });

  it('UPLOADING that goes RUNNING under us: stops the now-live deployment instead of throwing', async () => {
    store.addDeployment({ id: 'dep', status: 'UPLOADING', buildContainerId: 'build-1', outputPrefix: '__outputs/demo-app/dep/' });
    store.raceBeforeNextUpdate(() => {
      store.get('dep').status = 'RUNNING';
      store.projects.get('project-1')!.activeDeploymentId = 'dep';
    });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('STOPPED');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBeNull();
    // Per-deployment output is kept for retention, not deleted on stop.
    expect(deleteS3Prefix).not.toHaveBeenCalled();
  });

  it('STARTING: only flags cancelRequested — handleImageReady owns the finish', async () => {
    store.addDeployment({ id: 'dep', status: 'STARTING', type: 'DYNAMIC', buildContainerId: 'build-old' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('STARTING');
    expect(store.get('dep').cancelRequested).toBe(true);
    // The build container has long exited — no docker rm on it, no app container touched.
    expect(deploymentEngine.stopBuildTask).not.toHaveBeenCalled();
    expect(deploymentEngine.stopDynamicApp).not.toHaveBeenCalled();
  });

  it('RUNNING and current DYNAMIC: clears activeDeploymentId in the same claim and removes the app container, keeping the image', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'dep';
    store.addDeployment({ id: 'dep', status: 'RUNNING', type: 'DYNAMIC', imageUri: IMAGE, appContainerName: 'dreamer-app-demo-app' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('STOPPED');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBeNull();
    expect(deploymentEngine.stopDynamicApp).toHaveBeenCalledWith('dreamer-app-demo-app');
    expect(deploymentEngine.removeAppImage).not.toHaveBeenCalled(); // retention's job
    expect(redisMock.publish).toHaveBeenCalledWith('route-invalidate', expect.stringContaining('demo-app.'));
  });

  it('RUNNING legacy STATIC current: still deletes the shared prefix, but keeps per-deployment folders', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'dep';
    store.addDeployment({ id: 'dep', status: 'RUNNING', outputPrefix: '__outputs/demo-app/' });
    await stopDeployment('dep', 'user-1', META);
    expect(deleteS3Prefix).toHaveBeenCalledWith('__outputs/demo-app/', { keep: expect.any(Function) });
    const keep = deleteS3Prefix.mock.calls[0]![1].keep as (k: string) => boolean;
    expect(keep('__outputs/demo-app/6f1c2b1e-8d7a-4c1b-9b7e-0a1b2c3d4e5f/index.html')).toBe(true);
    expect(keep('__outputs/demo-app/index.html')).toBe(false);
    expect(store.get('dep').outputDeletedAt).toBeInstanceOf(Date);
  });

  it('READY: READY -> STOPPED without touching the live site', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'other';
    store.addDeployment({ id: 'dep', status: 'READY' });
    const result = await stopDeployment('dep', 'user-1', META);
    expect(result.status).toBe('STOPPED');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('other');
    expect(redisMock.del).not.toHaveBeenCalled();
  });

  it('terminal statuses are refused', async () => {
    store.addDeployment({ id: 'dep', status: 'FAILED' });
    await expect(stopDeployment('dep', 'user-1', META)).rejects.toMatchObject({ code: 'DEPLOYMENT_NOT_STOPPABLE' });
  });
});

describe('late build events after a stop', () => {
  it('an UPLOADING -> RUNNING event for a STOPPED deployment is a no-op', async () => {
    store.addDeployment({ id: 'dep', status: 'STOPPED' });
    await expect(transitionDeploymentStatus('dep', 'RUNNING', { url: 'https://demo-app.example' })).resolves.toBeNull();
    expect(store.get('dep').status).toBe('STOPPED');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBeNull();
  });
});

describe('handleImageReady', () => {
  const event = { type: 'image_ready' as const, imageUri: IMAGE, url: 'https://demo-app.example' };

  it('does nothing when it loses the BUILDING -> STARTING claim (stopped during the build)', async () => {
    store.addDeployment({ id: 'dep', status: 'STOPPED', type: 'DYNAMIC' });
    await expect(handleImageReady('dep', event)).resolves.toBeNull();
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
  });

  it('swaps the container, goes RUNNING, stores the per-deployment image and demotes the old current to READY (image kept)', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'old';
    store.addDeployment({ id: 'old', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:old' });
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });

    const live = await handleImageReady('dep', event);

    expect(live?.status).toBe('RUNNING');
    expect(deploymentEngine.deployDynamicApp).toHaveBeenCalledWith(
      expect.objectContaining({ deploymentId: 'dep', projectSlug: 'demo-app', imageUri: IMAGE }),
      expect.objectContaining({ shouldAbort: expect.any(Function) })
    );
    expect(store.get('dep')).toMatchObject({ imageUri: IMAGE, appContainerName: 'dreamer-app-demo-app', appUrl: HANDLE.appUrl });
    expect(store.get('old').status).toBe('READY');
    // Its own image is still there: promotable, not marked deleted.
    expect(store.get('old').outputDeletedAt).toBeNull();
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('dep');
  });

  it('a legacy (shared-tag) DYNAMIC current is demoted with its output marked gone', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'old';
    store.addDeployment({ id: 'old', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app:demo-app' });
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });

    await handleImageReady('dep', event);

    expect(store.get('old').status).toBe('READY');
    expect(store.get('old').outputDeletedAt).toBeInstanceOf(Date);
  });

  it('builds with the env snapshot the deployment was created with', async () => {
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });
    const { encryptForColumn } = await import('@api/lib/crypto');
    const enc = encryptForColumn('snap-value');
    prismaMock.deploymentEnvSnapshot.findMany.mockResolvedValue([{ deploymentId: 'dep', key: 'API_URL', ...enc }]);

    await handleImageReady('dep', event);

    expect(deploymentEngine.deployDynamicApp.mock.calls[0]![0].userEnvVars).toEqual([{ name: 'API_URL', value: 'snap-value' }]);
    expect(prismaMock.envVariable.findMany).not.toHaveBeenCalled();
  });

  it('a stop while the container boots leaves live untouched: deployDynamicApp aborts the swap, STOPPED', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'old';
    store.addDeployment({ id: 'old', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:old' });
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });
    deploymentEngine.deployDynamicApp.mockImplementation(async (_job: unknown, opts: { shouldAbort: () => Promise<boolean> }) => {
      // The user presses Stop while the new container is booting.
      await stopDeployment('dep', 'user-1', META);
      return (await opts.shouldAbort()) ? null : HANDLE;
    });

    const result = await handleImageReady('dep', event);

    expect(result?.status).toBe('STOPPED');
    expect(store.get('old').status).toBe('RUNNING');
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('old');
  });

  it('a stop that lands after the swap but before the RUNNING claim: the claim loses and the previous image goes back', async () => {
    store.projects.get('project-1')!.activeDeploymentId = 'old';
    store.addDeployment({ id: 'old', status: 'RUNNING', type: 'DYNAMIC', imageUri: 'dreamer-app-demo-app:old' });
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });
    deploymentEngine.deployDynamicApp.mockImplementationOnce(async () => {
      store.get('dep').cancelRequested = true;
      return HANDLE;
    });

    const result = await handleImageReady('dep', event);

    expect(result?.status).toBe('STOPPED');
    expect(deploymentEngine.deployDynamicApp).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ deploymentId: 'old', imageUri: 'dreamer-app-demo-app:old' }),
      {}
    );
    expect(store.projects.get('project-1')!.activeDeploymentId).toBe('old');
  });

  it('a deleted project fails the deployment without starting a container', async () => {
    store.projects.get('project-1')!.deletedAt = new Date();
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });
    const result = await handleImageReady('dep', event);
    expect(result?.status).toBe('FAILED');
    expect(store.get('dep').errorCode).toBe('PROJECT_NOT_FOUND');
    expect(deploymentEngine.deployDynamicApp).not.toHaveBeenCalled();
  });

  it('resumes a STARTING row for the same image (previous owner died)', async () => {
    store.addDeployment({ id: 'dep', status: 'STARTING', type: 'DYNAMIC', imageUri: IMAGE });
    const live = await handleImageReady('dep', event);
    expect(live?.status).toBe('RUNNING');
  });

  it('a container that never becomes healthy fails the deployment', async () => {
    store.addDeployment({ id: 'dep', status: 'BUILDING', type: 'DYNAMIC' });
    deploymentEngine.deployDynamicApp.mockRejectedValueOnce(new Error('did not become healthy'));
    const result = await handleImageReady('dep', event);
    expect(result?.status).toBe('FAILED');
    expect(store.get('dep').errorCode).toBe('CONTAINER_DEPLOY_FAILED');
  });
});
