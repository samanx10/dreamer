import '../../setup/test-env';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../../mocks/prisma.mock';

const prismaMock = createPrismaMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
const { getOnboardingStatus } = await import('@api/onboarding/onboarding.service');

beforeEach(() => vi.clearAllMocks());

describe('getOnboardingStatus', () => {
  it('is empty for a new account', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ personalAccessToken: null });
    prismaMock.project.findFirst.mockResolvedValue(null);
    prismaMock.deployment.findFirst.mockResolvedValue(null);
    await expect(getOnboardingStatus('u')).resolves.toEqual({ gitTokenSet: false, project: null, deployment: null, hasBeenLive: false });
  });

  it('counts anything that was ever live, deleted projects included', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ personalAccessToken: 'encrypted' });
    prismaMock.project.findFirst.mockResolvedValue({ id: 'p', name: 'site', deployments: [{ id: 'd', status: 'FAILED' }] });
    prismaMock.deployment.findFirst.mockResolvedValue({ id: 'old' });
    await expect(getOnboardingStatus('u')).resolves.toEqual({
      gitTokenSet: true, project: { id: 'p', name: 'site' }, deployment: { id: 'd', status: 'FAILED' }, hasBeenLive: true,
    });
    expect(prismaMock.deployment.findFirst.mock.calls[0][0].where).toEqual({ project: { userId: 'u' }, deployedAt: { not: null } });
  });
});
