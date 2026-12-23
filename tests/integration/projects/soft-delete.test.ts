import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { buildFakeProject } from '../../fixtures/build-fake-project';

const prismaMock: PrismaMock = createPrismaMock();
const teardownDeletedProject = vi.fn();
const deleteS3Prefix = vi.fn();

vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/s3-client', () => ({ deleteS3Prefix }));
vi.mock('@api/deployments/deployment.service', () => ({ teardownDeletedProject }));

const { softDeleteProject } = await import('@api/projects/project.service');

const META = { ipAddress: '203.0.113.10', userAgent: 'vitest' };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.project.update.mockResolvedValue({});
  prismaMock.auditLog.create.mockResolvedValue({});
  deleteS3Prefix.mockResolvedValue(undefined);
  teardownDeletedProject.mockResolvedValue(undefined);
});

describe('softDeleteProject', () => {
  it('marks the project deleted, then tears down its deployments and its MinIO output', async () => {
    const project = buildFakeProject();
    prismaMock.project.findFirst.mockResolvedValue(project);

    await softDeleteProject(project.id, project.userId, META);

    expect(prismaMock.project.update).toHaveBeenCalledWith({
      where: { id: project.id },
      data: { deletedAt: expect.any(Date) },
    });
    expect(teardownDeletedProject).toHaveBeenCalledWith(project, project.userId, META);
    // Teardown runs only after the row is marked deleted (no new deploys can start).
    expect(prismaMock.project.update.mock.invocationCallOrder[0]).toBeLessThan(
      teardownDeletedProject.mock.invocationCallOrder[0]
    );
    expect(deleteS3Prefix).toHaveBeenCalledWith(`__outputs/${project.slug}/`);
  });

  it('a teardown failure does not block the delete or the MinIO cleanup', async () => {
    const project = buildFakeProject();
    prismaMock.project.findFirst.mockResolvedValue(project);
    teardownDeletedProject.mockRejectedValue(new Error('boom'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(softDeleteProject(project.id, project.userId, META)).resolves.toBeUndefined();
    expect(deleteS3Prefix).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
