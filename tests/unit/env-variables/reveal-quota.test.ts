import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));

const { assertRevealQuota, revealEnvVariable, REVEAL_QUOTA_MAX, REVEAL_QUOTA_WINDOW_MS } = await import(
  '@api/env-variables/env-variables.service'
);
const { encryptForColumn } = await import('@api/lib/crypto');

const META = { ipAddress: '203.0.113.10', userAgent: 'vitest' };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe('assertRevealQuota', () => {
  it('counts against rl:reveal:{userId}:{projectId} with one atomic INCR+PEXPIRE script', async () => {
    redisMock.eval.mockResolvedValue(1);

    await expect(assertRevealQuota('user-1', 'project-1', META, 'env-1')).resolves.toBeUndefined();

    const [script, numKeys, key, windowMs] = redisMock.eval.mock.calls[0];
    expect(script).toContain("redis.call('INCR', KEYS[1])");
    expect(script).toContain("redis.call('PEXPIRE', KEYS[1], ARGV[1])");
    expect(numKeys).toBe(1);
    expect(key).toBe('rl:reveal:user-1:project-1');
    expect(windowMs).toBe(REVEAL_QUOTA_WINDOW_MS);
  });

  it('allows exactly REVEAL_QUOTA_MAX reveals per window', async () => {
    redisMock.eval.mockResolvedValue(REVEAL_QUOTA_MAX);
    await expect(assertRevealQuota('user-1', 'project-1', META, 'env-1')).resolves.toBeUndefined();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('throws a 429 past the limit and audit-logs the first throttled attempt', async () => {
    redisMock.eval.mockResolvedValue(REVEAL_QUOTA_MAX + 1);

    await expect(assertRevealQuota('user-1', 'project-1', META, 'env-1')).rejects.toMatchObject({
      statusCode: 429,
      code: 'REVEAL_RATE_LIMITED',
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        action: 'env_variable.reveal_throttled',
        resourceId: 'env-1',
        metadata: expect.objectContaining({ projectId: 'project-1', limit: REVEAL_QUOTA_MAX }),
      }),
    });
  });

  it('does not write another audit row for every later throttled attempt', async () => {
    redisMock.eval.mockResolvedValue(REVEAL_QUOTA_MAX + 5);
    await expect(assertRevealQuota('user-1', 'project-1', META, 'env-1')).rejects.toMatchObject({ statusCode: 429 });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('fails CLOSED (503) when Redis errors', async () => {
    redisMock.eval.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(assertRevealQuota('user-1', 'project-1', META, 'env-1')).rejects.toMatchObject({
      statusCode: 503,
      code: 'REVEAL_QUOTA_UNAVAILABLE',
    });
  });
});

describe('revealEnvVariable', () => {
  it('checks the quota only after ownership and never decrypts when throttled', async () => {
    const encrypted = encryptForColumn('s3cret');
    prismaMock.envVariable.findFirst.mockResolvedValue({
      id: 'env-1',
      projectId: 'project-1',
      key: 'API_KEY',
      value: encrypted.value,
      iv: encrypted.iv,
    });
    redisMock.eval.mockResolvedValue(REVEAL_QUOTA_MAX + 1);

    await expect(revealEnvVariable('env-1', 'user-1', META)).rejects.toMatchObject({ statusCode: 429 });
    expect(redisMock.eval.mock.calls[0][2]).toBe('rl:reveal:user-1:project-1');
    expect(prismaMock.auditLog.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'env_variable.reveal' }) })
    );
  });

  it('returns the value under the limit', async () => {
    const encrypted = encryptForColumn('s3cret');
    prismaMock.envVariable.findFirst.mockResolvedValue({
      id: 'env-1',
      projectId: 'project-1',
      key: 'API_KEY',
      value: encrypted.value,
      iv: encrypted.iv,
    });
    redisMock.eval.mockResolvedValue(1);

    await expect(revealEnvVariable('env-1', 'user-1', META)).resolves.toEqual({ value: 's3cret' });
  });

  it('an unknown/unowned id 404s without touching the quota', async () => {
    prismaMock.envVariable.findFirst.mockResolvedValue(null);
    await expect(revealEnvVariable('env-x', 'user-1', META)).rejects.toMatchObject({ statusCode: 404 });
    expect(redisMock.eval).not.toHaveBeenCalled();
  });
});
