import '../../setup/test-env';
import { describe, it, expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: { project: { findUnique: vi.fn() }, deployment: { findMany: vi.fn(), updateMany: vi.fn() } },
  redis: { set: vi.fn(), eval: vi.fn() },
  deleteS3Prefix: vi.fn(),
  deploymentEngine: { removeAppImage: vi.fn() },
}));

vi.mock('@api/lib/prisma', () => ({ prisma: mocks.prisma }));
vi.mock('@api/lib/redis', () => ({ redis: mocks.redis }));
vi.mock('@api/lib/s3-client', () => ({ deleteS3Prefix: mocks.deleteS3Prefix }));
vi.mock('@api/deployments/deployment-engine', async () => ({
  ...(await vi.importActual<typeof import('@api/deployments/deployment-engine')>('@api/deployments/deployment-engine')),
  deploymentEngine: mocks.deploymentEngine,
}));

const { selectRetention, retentionCount, applyRetentionForProject, DEFAULT_RETENTION_COUNT } = await import(
  '@api/deployments/retention'
);

type Row = Parameters<typeof selectRetention>[0][number];

function row(id: string, minutesAgo: number, overrides: Partial<Row> = {}): Row {
  return {
    id,
    status: 'READY',
    type: 'STATIC',
    createdAt: new Date(Date.UTC(2026, 11, 22) - minutesAgo * 60_000),
    isPinned: false,
    outputDeletedAt: null,
    outputPrefix: `__outputs/demo-app/${id}/`,
    imageUri: null,
    ...overrides,
  };
}

const opts = (over: Partial<{ keepCount: number; activeDeploymentId: string | null }> = {}) => ({
  keepCount: 2,
  activeDeploymentId: 'cur',
  projectSlug: 'demo-app',
  ...over,
});

describe('selectRetention', () => {
  it('keeps the newest N promotable outputs plus the current one, removes the rest', () => {
    const rows = [row('cur', 50, { status: 'RUNNING' }), row('r1', 1), row('r2', 2), row('r3', 3), row('r4', 4)];
    const plan = selectRetention(rows, opts());
    expect(plan.keep.sort()).toEqual(['cur', 'r1', 'r2']);
    expect(plan.remove.map((r) => r.id).sort()).toEqual(['r3', 'r4']);
  });

  it('never removes pinned outputs, even beyond N', () => {
    const rows = [row('cur', 0, { status: 'RUNNING' }), row('r1', 1), row('r2', 2), row('pinned', 99, { isPinned: true })];
    const plan = selectRetention(rows, opts({ keepCount: 1 }));
    expect(plan.keep).toContain('pinned');
    expect(plan.remove.map((r) => r.id)).toEqual(['r2']);
  });

  it('never touches builds still in flight', () => {
    const rows = [row('cur', 0, { status: 'RUNNING' }), row('building', 1, { status: 'UPLOADING' }), row('queued', 2, { status: 'QUEUED' })];
    const plan = selectRetention(rows, opts({ keepCount: 0 }));
    expect(plan.remove).toEqual([]);
  });

  it('removes failed, cancelled and stopped outputs (not promotable) regardless of age', () => {
    const rows = [
      row('cur', 10, { status: 'RUNNING' }),
      row('failed', 1, { status: 'FAILED' }),
      row('stopped', 2, { status: 'STOPPED' }),
      row('ok', 3),
    ];
    const plan = selectRetention(rows, opts({ keepCount: 5 }));
    expect(plan.remove.map((r) => r.id).sort()).toEqual(['failed', 'stopped']);
  });

  it('ignores rows whose output is already deleted', () => {
    const rows = [row('cur', 0, { status: 'RUNNING' }), row('gone', 1, { outputDeletedAt: new Date() })];
    expect(selectRetention(rows, opts()).remove).toEqual([]);
  });

  it('only deletes the legacy shared root once no kept row still serves from it', () => {
    const legacy = (id: string, minutesAgo: number, over: Partial<Row> = {}) =>
      row(id, minutesAgo, { outputPrefix: '__outputs/demo-app/', ...over });

    // The legacy current row is kept -> the root must stay.
    let plan = selectRetention([legacy('cur', 9, { status: 'RUNNING' }), legacy('old', 10, { status: 'FAILED' })], opts());
    expect(plan.remove.map((r) => r.id)).toEqual(['old']);
    expect(plan.deleteLegacyRoot).toBe(false);

    // Current is per-deployment now and the last legacy row falls out -> root can go.
    plan = selectRetention([row('cur', 0, { status: 'RUNNING' }), row('r1', 1), legacy('legacy', 9)], opts({ keepCount: 1 }));
    expect(plan.remove.map((r) => r.id)).toEqual(['legacy']);
    expect(plan.deleteLegacyRoot).toBe(true);

    // A DYNAMIC legacy row never wrote to MinIO — it doesn't pin the root.
    plan = selectRetention(
      [row('cur', 0, { status: 'RUNNING' }), legacy('legacy', 9, { status: 'FAILED' }), legacy('dyn', 1, { type: 'DYNAMIC', status: 'READY' })],
      opts({ keepCount: 5 })
    );
    expect(plan.deleteLegacyRoot).toBe(true);
  });

  it('reads DEPLOYMENT_RETENTION_COUNT, falling back to the default on bad values', () => {
    process.env.DEPLOYMENT_RETENTION_COUNT = '3';
    expect(retentionCount()).toBe(3);
    process.env.DEPLOYMENT_RETENTION_COUNT = 'zero';
    expect(retentionCount()).toBe(DEFAULT_RETENTION_COUNT);
    delete process.env.DEPLOYMENT_RETENTION_COUNT;
    expect(retentionCount()).toBe(DEFAULT_RETENTION_COUNT);
  });
});

describe('applyRetentionForProject', () => {
  it('deletes a removed row\'s own MinIO folder or own Docker image, never a shared legacy image tag', async () => {
    mocks.redis.set.mockResolvedValue('OK');
    mocks.redis.eval.mockResolvedValue(1);
    mocks.prisma.project.findUnique.mockResolvedValue({ activeDeploymentId: 'cur' });
    mocks.prisma.deployment.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.deployment.findMany.mockResolvedValue([
      row('cur', 0, { status: 'RUNNING', type: 'DYNAMIC', outputPrefix: null, imageUri: 'dreamer-app-demo-app:cur' }),
      row('keep', 1, { type: 'DYNAMIC', outputPrefix: null, imageUri: 'dreamer-app-demo-app:keep' }),
      row('dyn', 2, { type: 'DYNAMIC', outputPrefix: null, imageUri: 'dreamer-app-demo-app:dyn' }),
      row('legacy', 3, { type: 'DYNAMIC', outputPrefix: null, imageUri: 'dreamer-app:demo-app' }),
      row('static', 4),
    ]);

    const result = await applyRetentionForProject({ id: 'project-1', slug: 'demo-app' }, 1);

    expect(result.removed).toBe(3);
    expect(mocks.deploymentEngine.removeAppImage).toHaveBeenCalledTimes(1);
    expect(mocks.deploymentEngine.removeAppImage).toHaveBeenCalledWith('dreamer-app-demo-app:dyn');
    expect(mocks.deleteS3Prefix).toHaveBeenCalledWith('__outputs/demo-app/static/');
    // Holds the project's switch lock while deleting.
    expect(mocks.redis.set).toHaveBeenCalledWith('deploy:switch-lock:project-1', expect.any(String), 'PX', expect.any(Number), 'NX');
  });
});

it('defaults to keeping 5 outputs on a VPS', () => {
  expect(DEFAULT_RETENTION_COUNT).toBe(5);
});
