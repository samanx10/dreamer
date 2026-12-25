import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateApiToken, isWellFormedApiToken, looksLikeApiToken } from '@api/api-tokens/api-token.format';
import { createApiTokenSchema, MAX_ACTIVE_TOKENS_PER_USER } from '@api/api-tokens/api-token.types';
import { createPrismaMock } from '../../mocks/prisma.mock';

const prismaMock = createPrismaMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));

const service = await import('@api/api-tokens/api-token.service');

const DAY = 24 * 60 * 60 * 1000;
const meta = { ipAddress: '203.0.113.4', userAgent: 'test' };
const grant = { name: 'CI', scopes: ['deployments:write' as const], expiresInDays: 30 };
const stored = (overrides = {}) => ({
  id: 'token-1',
  userId: 'user-1',
  name: 'CI',
  hint: 'dr_abcdefgh',
  tokenHash: 'hash',
  scopes: ['deployments:write'],
  source: 'dashboard',
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
  createdAt: new Date(),
  user: { id: 'user-1', email: 'ada@example.com', isActive: true },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.apiToken.count.mockResolvedValue(0);
  prismaMock.apiToken.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.apiToken.create.mockImplementation(async ({ data }: any) => stored(data));
});

describe('token format', () => {
  it('is prefixed, long and unique, and its checksum catches typos', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateApiToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) {
      expect(token).toMatch(/^dr_[0-9A-Za-z]{46}$/);
      expect(isWellFormedApiToken(token)).toBe(true);
      const typo = token.slice(0, 10) + (token[10] === 'a' ? 'b' : 'a') + token.slice(11);
      expect(isWellFormedApiToken(typo)).toBe(false);
    }
  });

  it('is never confused with a session JWT', () => {
    expect(looksLikeApiToken('eyJhbGciOiJIUzI1NiJ9.e30.x')).toBe(false);
    expect(looksLikeApiToken('dr_anything')).toBe(true);
  });
});

describe('createApiToken', () => {
  it('stores a SHA-256 hash and a hint, never the token', async () => {
    const { token, apiToken } = await service.createApiToken('user-1', grant, 'dashboard', meta);
    const data = prismaMock.apiToken.create.mock.calls[0]![0].data;
    expect(data.tokenHash).toBe(`sha256:${crypto.createHash('sha256').update(token).digest('hex')}`);
    expect(token.startsWith(data.hint)).toBe(true);

    const everythingElse = JSON.stringify([prismaMock.apiToken.create.mock.calls, prismaMock.auditLog.create.mock.calls, apiToken]);
    expect(everythingElse).not.toContain(token);
    expect(apiToken).not.toHaveProperty('tokenHash');
  });

  it('expires when asked to, and writes an audit row', async () => {
    await service.createApiToken('user-1', grant, 'cli', meta);
    const { expiresAt } = prismaMock.apiToken.create.mock.calls[0]![0].data;
    expect(Math.abs(expiresAt.getTime() - Date.now() - 30 * DAY)).toBeLessThan(5000);
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'api_token.create', resourceId: 'token-1' }) })
    );
  });

  it('refuses one over the limit, after locking the user row', async () => {
    prismaMock.apiToken.count.mockResolvedValue(MAX_ACTIVE_TOKENS_PER_USER);
    await expect(service.createApiToken('user-1', grant, 'dashboard', meta)).rejects.toMatchObject({ code: 'API_TOKEN_LIMIT' });
    expect(prismaMock.$queryRaw).toHaveBeenCalledOnce();
    expect(prismaMock.apiToken.create).not.toHaveBeenCalled();
  });
});

describe('last used', () => {
  it.each([
    ['never used', null, 1],
    ['used a minute ago', 60_000, 0],
    ['used an hour ago', 3_600_000, 1],
  ])('%s -> %s ms -> %i writes', async (_name, ago, writes) => {
    prismaMock.apiToken.findUnique.mockResolvedValue(stored({ lastUsedAt: ago === null ? null : new Date(Date.now() - ago) }));
    await service.authenticateApiToken(generateApiToken());
    expect(prismaMock.apiToken.updateMany).toHaveBeenCalledTimes(writes);
  });

  it('does not fail the request when it cannot be written', async () => {
    prismaMock.apiToken.findUnique.mockResolvedValue(stored());
    prismaMock.apiToken.updateMany.mockRejectedValue(new Error('read only'));
    await expect(service.authenticateApiToken(generateApiToken())).resolves.toMatchObject({ user: { id: 'user-1' } });
  });
});

describe('revokeApiToken', () => {
  it('only touches the caller’s own active token', async () => {
    await service.revokeApiToken('token-1', 'user-1', meta);
    expect(prismaMock.apiToken.updateMany.mock.calls[0]![0].where).toEqual({ id: 'token-1', userId: 'user-1', revokedAt: null });

    prismaMock.apiToken.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.revokeApiToken('token-1', 'someone-else', meta)).rejects.toMatchObject({ code: 'API_TOKEN_NOT_FOUND' });
  });
});

describe('createApiTokenSchema', () => {
  const parse = (body: unknown) => createApiTokenSchema.safeParse({ body });
  it('needs a name and at least one known scope', () => {
    expect(parse({ name: 'CI', scopes: ['projects:read'] }).success).toBe(true);
    expect(parse({ name: ' ', scopes: ['projects:read'] }).success).toBe(false);
    expect(parse({ name: 'CI', scopes: [] }).success).toBe(false);
    expect(parse({ name: 'CI', scopes: ['admin'] }).success).toBe(false);
  });
  it('allows no expiry only when asked for explicitly', () => {
    expect(parse({ name: 'CI', scopes: ['projects:read'] }).data?.body.expiresInDays).toBe(90);
    expect(parse({ name: 'CI', scopes: ['projects:read'], expiresInDays: null }).data?.body.expiresInDays).toBeNull();
    expect(parse({ name: 'CI', scopes: ['projects:read'], expiresInDays: 400 }).success).toBe(false);
  });
});
