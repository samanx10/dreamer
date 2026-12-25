import '../../setup/test-env';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../../mocks/prisma.mock';
import { buildFakeProject } from '../../fixtures/build-fake-project';

const prismaMock = createPrismaMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/s3-client', () => ({ deleteS3Prefix: vi.fn() }));
const { listProjectsForUser } = await import('@api/projects/project.service');

const HOUR = 3_600_000;
const failed = { id: 'new', slug: 'new', status: 'FAILED', url: null, branch: 'main', commitMessage: null, commitAuthor: 'Sam', createdAt: new Date() };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.project.findMany.mockResolvedValue([
    { ...buildFakeProject({ id: 'p1', activeDeploymentId: 'old' }), deployments: [failed], _count: { deployments: 2 } },
  ]);
  prismaMock.deployment.findMany.mockResolvedValue([{ id: 'old', url: 'https://demo.example' }]);
  prismaMock.projectMetricInterval.findMany.mockResolvedValue([]);
});

describe('listProjectsForUser', () => {
  it('reports the serving URL even when a newer build failed', async () => {
    const [project] = await listProjectsForUser('u1');
    expect(project.productionUrl).toBe('https://demo.example');
    expect(project.latestDeployment).toMatchObject({ status: 'FAILED', commitAuthor: 'Sam' });
  });

  it('sums requests into 24 hourly buckets, oldest first', async () => {
    const hour = Math.floor(Date.now() / HOUR) * HOUR;
    prismaMock.projectMetricInterval.findMany.mockResolvedValue([
      { projectId: 'p1', intervalStart: new Date(hour), requestCount: 3 },
      { projectId: 'p1', intervalStart: new Date(hour), requestCount: 4 },
      { projectId: 'p1', intervalStart: new Date(hour - 23 * HOUR), requestCount: 5 },
    ]);
    const [project] = await listProjectsForUser('u1');
    expect(project.requests24h).toHaveLength(24);
    expect(project.requests24h?.[0]).toBe(5);
    expect(project.requests24h?.[23]).toBe(7);
  });

  it('still lists projects when metrics fail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    prismaMock.projectMetricInterval.findMany.mockRejectedValue(new Error('down'));
    const [project] = await listProjectsForUser('u1');
    expect(project.requests24h).toBeNull();
  });
});
