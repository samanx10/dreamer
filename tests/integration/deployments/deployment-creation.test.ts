import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock, createBuildQueueMock } from '../../mocks/singletons.mock';
import { buildFakeProject } from '../../fixtures/build-fake-project';
import { detectFramework } from '@api/build-config/framework-detector';
import { loadRepoFixture } from '../../fixtures/load-repo-fixture';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
const buildQueueMock = createBuildQueueMock();
const assertProjectOwnership = vi.fn();

vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));
vi.mock('@api/lib/queue', () => ({ buildQueue: buildQueueMock, BUILD_QUEUE_NAME: 'build-tasks' }));
// project.service.ts is imported by its concrete file path (not the
// projects/index.ts barrel — see deployment.service.ts's own comment on
// that import), so that's the path mocked here too.
vi.mock('@api/projects/project.service', () => ({ assertProjectOwnership }));

const { createDeployment, rollbackDeployment } = await import('@api/deployments/deployment.service');

const AUDIT_META = { ipAddress: '203.0.113.10', userAgent: 'vitest' };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.envVariable.findMany.mockResolvedValue([]);
  prismaMock.deployment.findUnique.mockResolvedValue(null); // no slug collision
  prismaMock.$transaction.mockImplementation(async (cb: (tx: PrismaMock) => unknown) => cb(prismaMock));
  buildQueueMock.add.mockResolvedValue({ id: 'mock-job-id' });
});

/**
 * Builds a fake `Deployment` row shaped the way `prisma.deployment.create`
 * would return it inside createDeploymentInternal's transaction — carrying
 * forward whatever `type`/`framework` the caller passed in `data`, exactly
 * like a real INSERT ... RETURNING would.
 */
function fakeCreatedDeploymentFromInput(input: { data: Record<string, unknown> }) {
  return {
    id: 'deployment-uuid-1',
    projectId: input.data.projectId,
    slug: input.data.slug,
    status: 'QUEUED',
    type: input.data.type,
    framework: input.data.framework,
    environment: input.data.environment,
    branch: input.data.branch,
    commitHash: input.data.commitHash ?? null,
    commitMessage: null,
    commitAuthor: null,
    deployedById: input.data.deployedById,
    url: null,
    errorMessage: null,
    errorCode: null,
    errorStep: null,
    buildDurationMs: null,
    uploadedFileCount: null,
    imageSizeBytes: null,
    triggeredBy: input.data.triggeredBy,
    queuedAt: new Date(),
    buildStartedAt: null,
    buildFinishedAt: null,
    deployedAt: null,
    stoppedAt: null,
    createdAt: new Date(),
  };
}

describe('createDeployment — demo dynamic repo (Next.js) end to end', () => {
  it('a project detected as Next.js SSR (DYNAMIC) creates a deployment with type DYNAMIC / framework NEXT_SSR', async () => {
    // Ties framework-detector.ts's actual output for the demo Next.js repo
    // fixture directly into what gets persisted on the Deployment row —
    // the same detection result computed at project-import time
    // (project.detectedDeploymentType/detectedFramework) is what
    // createDeploymentInternal copies onto every new deployment.
    const { detectionInput, nextConfig } = loadRepoFixture('nextjs-dynamic');
    const detection = detectFramework(detectionInput, nextConfig);
    expect(detection.preset.deploymentType).toBe('DYNAMIC'); // sanity: detector really did classify it dynamic

    const project = buildFakeProject({
      defaultBranch: 'main',
      isPrivate: false,
      detectedDeploymentType: detection.preset.deploymentType,
      detectedFramework: detection.preset.frameworkEnum,
    });
    assertProjectOwnership.mockResolvedValue(project);
    prismaMock.deployment.create.mockImplementation(async (input: { data: Record<string, unknown> }) =>
      fakeCreatedDeploymentFromInput(input)
    );

    const result = await createDeployment(project.id, project.userId, {}, AUDIT_META);

    expect(result.type).toBe('DYNAMIC');
    expect(result.framework).toBe('NEXT_SSR');
    expect(result.environment).toBe('PRODUCTION'); // branch === project.defaultBranch

    // The BullMQ job payload is what build-engine actually reads to pick
    // its build path — deploymentType/framework must reach it too, not
    // just the DB row.
    expect(buildQueueMock.add).toHaveBeenCalledWith(
      'launch-build',
      expect.objectContaining({ deploymentType: 'DYNAMIC', framework: 'NEXT_SSR' }),
      { jobId: 'deployment-uuid-1' }
    );
  });
});

describe('createDeployment — demo static repo (React) end to end', () => {
  it('a project detected as React + Vite (STATIC) creates a deployment with type STATIC / framework REACT_VITE', async () => {
    const { detectionInput } = loadRepoFixture('react-vite');
    const detection = detectFramework(detectionInput);
    expect(detection.preset.deploymentType).toBe('STATIC');

    const project = buildFakeProject({
      defaultBranch: 'main',
      isPrivate: false,
      detectedDeploymentType: detection.preset.deploymentType,
      detectedFramework: detection.preset.frameworkEnum,
    });
    assertProjectOwnership.mockResolvedValue(project);
    prismaMock.deployment.create.mockImplementation(async (input: { data: Record<string, unknown> }) =>
      fakeCreatedDeploymentFromInput(input)
    );

    const result = await createDeployment(project.id, project.userId, {}, AUDIT_META);

    expect(result.type).toBe('STATIC');
    expect(result.framework).toBe('REACT_VITE');

    // Immutable per-deployment output folder, decided at create time (#2).
    const createdWith = prismaMock.deployment.create.mock.calls[0]![0] as { data: { id: string; outputPrefix: string } };
    expect(createdWith.data.outputPrefix).toBe(`__outputs/${project.slug}/${createdWith.data.id}/`);
    expect(buildQueueMock.add).toHaveBeenCalledWith(
      'launch-build',
      expect.objectContaining({ outputPrefix: createdWith.data.outputPrefix }),
      expect.anything()
    );

    expect(buildQueueMock.add).toHaveBeenCalledWith(
      'launch-build',
      expect.objectContaining({ deploymentType: 'STATIC', framework: 'REACT_VITE' }),
      { jobId: 'deployment-uuid-1' }
    );
  });

  it('a React CRA project also resolves to STATIC / REACT_CRA', async () => {
    const { detectionInput } = loadRepoFixture('react-cra');
    const detection = detectFramework(detectionInput);

    const project = buildFakeProject({
      detectedDeploymentType: detection.preset.deploymentType,
      detectedFramework: detection.preset.frameworkEnum,
    });
    assertProjectOwnership.mockResolvedValue(project);
    prismaMock.deployment.create.mockImplementation(async (input: { data: Record<string, unknown> }) =>
      fakeCreatedDeploymentFromInput(input)
    );

    const result = await createDeployment(project.id, project.userId, {}, AUDIT_META);

    expect(result.type).toBe('STATIC');
    expect(result.framework).toBe('REACT_CRA');
  });
});

describe('createDeployment — branch targeting decides PRODUCTION vs PREVIEW environment', () => {
  it('deploying the default branch is a PRODUCTION environment deployment', async () => {
    const project = buildFakeProject({ defaultBranch: 'main' });
    assertProjectOwnership.mockResolvedValue(project);
    prismaMock.deployment.create.mockImplementation(async (input: { data: Record<string, unknown> }) =>
      fakeCreatedDeploymentFromInput(input)
    );

    const result = await createDeployment(project.id, project.userId, { branch: 'main' }, AUDIT_META);
    expect(result.environment).toBe('PRODUCTION');
  });

  it('refuses an option-like stored default branch before it can reach git', async () => {
    const project = buildFakeProject({ defaultBranch: '--upload-pack=x' });
    assertProjectOwnership.mockResolvedValue(project);

    await expect(createDeployment(project.id, project.userId, {}, AUDIT_META)).rejects.toMatchObject({
      code: 'INVALID_BRANCH',
    });
    expect(prismaMock.deployment.create).not.toHaveBeenCalled();
  });

  it('refuses a non-default branch — previews are not supported yet (#13)', async () => {
    // Outputs are per deployment now, but a preview going RUNNING would still
    // repoint the project's live pointer, so the guard stays.
    const project = buildFakeProject({ defaultBranch: 'main' });
    assertProjectOwnership.mockResolvedValue(project);

    await expect(createDeployment(project.id, project.userId, { branch: 'feature/x' }, AUDIT_META)).rejects.toMatchObject({
      statusCode: 409,
      code: 'PREVIEW_DEPLOYMENTS_UNSUPPORTED',
    });
    expect(prismaMock.deployment.create).not.toHaveBeenCalled();
    expect(buildQueueMock.add).not.toHaveBeenCalled();
  });
});

describe('rollbackDeployment — branch guard', () => {
  function rollbackTarget(branch: string | null) {
    return {
      id: 'old-deployment',
      projectId: 'project-uuid-1',
      status: 'STOPPED',
      branch,
      commitHash: 'abc1234def5678',
      stateTransitions: [],
    };
  }

  it('still rolls back to an older commit of the default branch', async () => {
    const project = buildFakeProject({ defaultBranch: 'main' });
    assertProjectOwnership.mockResolvedValue(project);
    prismaMock.deployment.findFirst.mockResolvedValue(rollbackTarget('main'));
    prismaMock.deployment.create.mockImplementation(async (input: { data: Record<string, unknown> }) =>
      fakeCreatedDeploymentFromInput(input)
    );

    const result = await rollbackDeployment('old-deployment', project.userId, AUDIT_META);

    // STOPPED target: rebuilt from its commit (only READY/current outputs switch instantly).
    expect(result.mode).toBe('rebuild');
    expect(result.deployment.environment).toBe('PRODUCTION');
    expect(buildQueueMock.add).toHaveBeenCalledWith(
      'launch-build',
      expect.objectContaining({ branch: 'main', commitHash: 'abc1234def5678' }),
      { jobId: 'deployment-uuid-1' }
    );
  });

  it('refuses to roll back to a deployment of a branch that is no longer the default', async () => {
    const project = buildFakeProject({ defaultBranch: 'main' });
    assertProjectOwnership.mockResolvedValue(project);
    prismaMock.deployment.findFirst.mockResolvedValue(rollbackTarget('old-main'));

    await expect(rollbackDeployment('old-deployment', project.userId, AUDIT_META)).rejects.toMatchObject({
      code: 'PREVIEW_DEPLOYMENTS_UNSUPPORTED',
    });
    expect(buildQueueMock.add).not.toHaveBeenCalled();
  });
});

describe('createDeployment — queue enqueue failure', () => {
  it('marks the deployment FAILED (not stuck QUEUED) when enqueueing the build job throws', async () => {
    const project = buildFakeProject();
    assertProjectOwnership.mockResolvedValue(project);

    let createdDeployment: Record<string, unknown> | undefined;
    prismaMock.deployment.create.mockImplementation(async (input: { data: Record<string, unknown> }) => {
      createdDeployment = fakeCreatedDeploymentFromInput(input);
      return createdDeployment;
    });
    // transitionDeploymentStatus (on the enqueue-failure path) is a
    // conditional claim: read the row, UPDATE ... WHERE status = 'QUEUED',
    // read it back — all inside one transaction.
    prismaMock.deployment.findUnique.mockImplementation(async (args: { where: { id?: string } }) =>
      args.where.id ? (createdDeployment ?? null) : null
    );
    prismaMock.deployment.updateMany.mockImplementation(async (input: { where: { status: string }; data: Record<string, unknown> }) => {
      if (!createdDeployment || createdDeployment.status !== input.where.status) return { count: 0 };
      createdDeployment = { ...createdDeployment, ...input.data };
      return { count: 1 };
    });
    buildQueueMock.add.mockRejectedValue(new Error('Redis connection refused'));

    const result = await createDeployment(project.id, project.userId, {}, AUDIT_META);

    expect(result.status).toBe('FAILED');
    expect(prismaMock.deployment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'QUEUED' }),
        data: expect.objectContaining({ status: 'FAILED', errorCode: 'QUEUE_ENQUEUE_FAILED' }),
      })
    );
    expect(prismaMock.deploymentStateTransition.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ toStatus: 'FAILED', fromStatus: 'QUEUED' }),
      })
    );
  });
});
