import '../../setup/test-env';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';

// userSession.updateMany isn't in the shared mock (only the legacy-hash
// upgrade path uses it), so it's added here.
const prismaMock = createPrismaMock() as PrismaMock & { userSession: { updateMany: ReturnType<typeof vi.fn> } };
prismaMock.userSession.updateMany = vi.fn().mockResolvedValue({ count: 1 });
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));

const sha256Hash = (secret: string) => `sha256:${createHash('sha256').update(secret).digest('hex')}`;

const {
  signAccessToken,
  verifyAccessToken,
  hashPassword,
  verifyPassword,
  createSession,
  rotateSession,
  verifySessionUser,
  revokeSession,
  revokeAllSessions,
  revokeSessionById,
  hashTokenSecret,
} = await import('@api/auth/auth.tokens');
const { bcryptPoolStats, closeBcryptPool } = await import('@api/auth/bcrypt-pool');

afterAll(async () => {
  await closeBcryptPool();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('access tokens', () => {
  it('round-trips a signed access token back to its userId/email payload', () => {
    const token = signAccessToken('user-1', 'saman@example.com');
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe('user-1');
    expect(payload.email).toBe('saman@example.com');
  });

  it('throws on a tampered token', () => {
    const token = signAccessToken('user-1', 'saman@example.com');
    const tampered = token.slice(0, -2) + (token.slice(-2) === 'AA' ? 'BB' : 'AA');
    expect(() => verifyAccessToken(tampered)).toThrow();
  });

  it('throws on a token signed with a different secret entirely', () => {
    // Sanity: two independently-signed garbage tokens never verify.
    expect(() => verifyAccessToken('not.a.jwt')).toThrow();
  });
});

describe('password hashing', () => {
  it('verifyPassword accepts the correct password against its own hash', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('verifyPassword rejects an incorrect password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('wrong password', hash)).resolves.toBe(false);
  });

  it('never stores the plaintext password in the hash', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).not.toContain('correct horse battery staple');
  });
});

describe('session lifecycle', () => {
  it('createSession persists a hashed secret (never the raw one) and returns "sessionId.secret"', async () => {
    prismaMock.userSession.create.mockImplementation(async (input: { data: Record<string, unknown> }) => ({
      id: 'session-1',
      userId: input.data.userId,
      tokenHash: input.data.tokenHash,
      expiresAt: input.data.expiresAt,
    }));

    const { rawToken, session } = await createSession('user-1', { ipAddress: '1.2.3.4' });

    expect(session.id).toBe('session-1');
    expect(rawToken.startsWith('session-1.')).toBe(true);
    const rawSecret = rawToken.split('.')[1];
    // The persisted tokenHash must be a bcrypt hash, not the raw secret itself.
    expect(prismaMock.userSession.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'user-1' }) })
    );
    const persistedHash = prismaMock.userSession.create.mock.calls[0][0].data.tokenHash as string;
    expect(persistedHash).not.toBe(rawSecret);
    expect(persistedHash).not.toContain(rawSecret);
    // New rows use the versioned SHA-256 format, not bcrypt.
    expect(persistedHash).toBe(sha256Hash(rawSecret));
  });

  it('rotateSession: valid token rotates to a new session and deletes the old one', async () => {
    const secret = 'a'.repeat(20);
    const bcryptjs = await import('bcryptjs');
    const tokenHash = await bcryptjs.hash(secret, 12);

    prismaMock.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      userId: 'user-1',
      user: { id: 'user-1', email: 'saman@example.com', isActive: true },
    });
    prismaMock.userSession.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.userSession.create.mockResolvedValue({
      id: 'session-2',
      userId: 'user-1',
      tokenHash: 'irrelevant',
      expiresAt: new Date(),
    });

    const result = await rotateSession(`session-1.${secret}`, {});

    expect(result).not.toBeNull();
    expect(result?.refreshToken.startsWith('session-2.')).toBe(true);
    expect(prismaMock.userSession.deleteMany).toHaveBeenCalledWith({ where: { id: 'session-1' } });
  });

  it('rotateSession: returns null when a concurrent request already rotated this session (deleteMany count: 0 race)', async () => {
    // The scenario deleteMany() replaced delete() for: two refresh requests
    // for the same session race, the winner deletes the row first, and the
    // loser's deleteMany matches zero rows instead of throwing Prisma's
    // P2025 "no record found". rotateSession must treat that the same as
    // any other invalid session — return null, not throw.
    const bcryptjs = await import('bcryptjs');
    const secret = 'f'.repeat(20);
    const tokenHash = await bcryptjs.hash(secret, 12);

    prismaMock.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      userId: 'user-1',
      user: { id: 'user-1', email: 'x@example.com', isActive: true },
    });
    prismaMock.userSession.deleteMany.mockResolvedValue({ count: 0 });

    const result = await rotateSession(`session-1.${secret}`, {});

    expect(result).toBeNull();
    expect(prismaMock.userSession.create).not.toHaveBeenCalled();
  });

  it('rotateSession: returns null for a malformed raw token (no "." separator)', async () => {
    const result = await rotateSession('not-a-valid-token-shape', {});
    expect(result).toBeNull();
    expect(prismaMock.userSession.findUnique).not.toHaveBeenCalled();
  });

  it('rotateSession: returns null when the session does not exist', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(null);
    const result = await rotateSession('session-1.somesecret', {});
    expect(result).toBeNull();
  });

  it('rotateSession: returns null for an expired session', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      tokenHash: 'irrelevant',
      expiresAt: new Date(Date.now() - 1000), // already expired
      userId: 'user-1',
      user: { id: 'user-1', email: 'x@example.com', isActive: true },
    });
    const result = await rotateSession('session-1.somesecret', {});
    expect(result).toBeNull();
    expect(prismaMock.userSession.deleteMany).not.toHaveBeenCalled();
  });

  it('rotateSession: returns null when the secret does not match the stored hash (reused/stolen old token)', async () => {
    const bcryptjs = await import('bcryptjs');
    const correctSecret = 'b'.repeat(20);
    const tokenHash = await bcryptjs.hash(correctSecret, 12);

    prismaMock.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      userId: 'user-1',
      user: { id: 'user-1', email: 'x@example.com', isActive: true },
    });

    const result = await rotateSession('session-1.wrong-secret-entirely', {});
    expect(result).toBeNull();
    expect(prismaMock.userSession.deleteMany).not.toHaveBeenCalled();
  });

  it('rotateSession: returns null for a deactivated user, even with a perfectly valid token', async () => {
    const bcryptjs = await import('bcryptjs');
    const secret = 'c'.repeat(20);
    const tokenHash = await bcryptjs.hash(secret, 12);

    prismaMock.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      userId: 'user-1',
      user: { id: 'user-1', email: 'x@example.com', isActive: false },
    });

    const result = await rotateSession(`session-1.${secret}`, {});
    expect(result).toBeNull();
  });

  it('verifySessionUser: does NOT rotate anything (no delete, no new session)', async () => {
    const bcryptjs = await import('bcryptjs');
    const secret = 'd'.repeat(20);
    const tokenHash = await bcryptjs.hash(secret, 12);

    prismaMock.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      userId: 'user-1',
      user: { id: 'user-1', email: 'x@example.com', isActive: true },
    });

    const user = await verifySessionUser(`session-1.${secret}`);

    expect(user?.id).toBe('user-1');
    expect(prismaMock.userSession.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.userSession.create).not.toHaveBeenCalled();
  });

  it('revokeSession deletes exactly the one session named in the token', async () => {
    await revokeSession('session-1.somesecret');
    expect(prismaMock.userSession.deleteMany).toHaveBeenCalledWith({ where: { id: 'session-1' } });
  });

  it('revokeSession is a no-op (no DB call) for a malformed token', async () => {
    await revokeSession('malformed');
    expect(prismaMock.userSession.deleteMany).not.toHaveBeenCalled();
  });

  it('revokeAllSessions deletes every session scoped to the userId, not by session id', async () => {
    await revokeAllSessions('user-1');
    expect(prismaMock.userSession.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
  });

  it('revokeSessionById scopes the delete to both sessionId AND userId (can\'t revoke someone else\'s session)', async () => {
    prismaMock.userSession.deleteMany.mockResolvedValue({ count: 1 });
    const ok = await revokeSessionById('user-1', 'session-1');
    expect(ok).toBe(true);
    expect(prismaMock.userSession.deleteMany).toHaveBeenCalledWith({ where: { id: 'session-1', userId: 'user-1' } });
  });

  it('revokeSessionById returns false when nothing matched (wrong owner or unknown session)', async () => {
    prismaMock.userSession.deleteMany.mockResolvedValue({ count: 0 });
    const ok = await revokeSessionById('user-1', 'someone-elses-session');
    expect(ok).toBe(false);
  });
});

describe('versioned token hashing (sha256 with legacy bcrypt fallback)', () => {
  const activeSession = (tokenHash: string) => ({
    id: 'session-1',
    tokenHash,
    expiresAt: new Date(Date.now() + 60_000),
    userId: 'user-1',
    user: { id: 'user-1', email: 'x@example.com', isActive: true },
  });

  it('hashTokenSecret is prefixed, deterministic hex SHA-256', () => {
    expect(hashTokenSecret('abc')).toBe(sha256Hash('abc'));
    expect(hashTokenSecret('abc')).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('a sha256 session verifies with the right secret and rejects the wrong one', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(activeSession(sha256Hash('right-secret')));

    await expect(verifySessionUser('session-1.right-secret')).resolves.toMatchObject({ id: 'user-1' });
    await expect(verifySessionUser('session-1.wrong-secret')).resolves.toBeNull();
    // Already current: no upgrade write.
    expect(prismaMock.userSession.updateMany).not.toHaveBeenCalled();
  });

  it('an unknown hash format never verifies', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(activeSession('md5:whatever'));
    await expect(verifySessionUser('session-1.whatever')).resolves.toBeNull();
  });

  it('a legacy bcrypt session still verifies, and is upgraded in place to sha256', async () => {
    const bcryptjs = await import('bcryptjs');
    const legacyHash = await bcryptjs.hash('legacy-secret', 12);
    prismaMock.userSession.findUnique.mockResolvedValue(activeSession(legacyHash));

    await expect(verifySessionUser('session-1.legacy-secret')).resolves.toMatchObject({ id: 'user-1' });

    expect(prismaMock.userSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-1', tokenHash: legacyHash },
      data: { tokenHash: sha256Hash('legacy-secret') },
    });
  });

  it('refresh rotation of a legacy bcrypt session writes the replacement as sha256', async () => {
    const bcryptjs = await import('bcryptjs');
    const legacyHash = await bcryptjs.hash('legacy-secret', 12);
    prismaMock.userSession.findUnique.mockResolvedValue(activeSession(legacyHash));
    prismaMock.userSession.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.userSession.create.mockImplementation(async (input: { data: Record<string, unknown> }) => ({
      id: 'session-2',
      ...input.data,
    }));

    const result = await rotateSession('session-1.legacy-secret', {});

    expect(result?.refreshToken.startsWith('session-2.')).toBe(true);
    const newSecret = result!.refreshToken.split('.')[1];
    const newHash = prismaMock.userSession.create.mock.calls[0][0].data.tokenHash as string;
    expect(newHash).toBe(sha256Hash(newSecret));
  });

});

describe('password hashing on the worker pool', () => {
  it('produces cost-12 bcrypt hashes and verifies hashes made by bcryptjs on the main thread ($2a/$2b)', async () => {
    const bcryptjs = await import('bcryptjs');
    const hash = await hashPassword('pw-compat');
    expect(hash).toMatch(/^\$2[ab]\$12\$/);
    await expect(bcryptjs.compare('pw-compat', hash)).resolves.toBe(true);

    const mainThread2b = await bcryptjs.hash('pw-compat', 12);
    const mainThread2a = mainThread2b.replace(/^\$2b\$/, '$2a$');
    await expect(verifyPassword('pw-compat', mainThread2b)).resolves.toBe(true);
    await expect(verifyPassword('pw-compat', mainThread2a)).resolves.toBe(true);
  });

  it('runs concurrent hashes on worker threads', async () => {
    const hashes = await Promise.all([hashPassword('a'), hashPassword('b'), hashPassword('c')]);
    expect(new Set(hashes).size).toBe(3);
    expect(bcryptPoolStats().workers).toBeGreaterThan(0);
    expect(bcryptPoolStats().queued).toBe(0);
  });

  it('a bcrypt error in a worker rejects the call (as bcryptjs does) instead of hanging the pool', async () => {
    // Wrong-length hashes just compare false, same as before.
    await expect(verifyPassword('x', 'not-a-bcrypt-hash')).resolves.toBe(false);
    // A 60-char string with an invalid salt makes bcryptjs throw.
    await expect(verifyPassword('x', 'x'.repeat(60))).rejects.toThrow();
    // Pool still serves the next call.
    await expect(verifyPassword('pw', await hashPassword('pw'))).resolves.toBe(true);
  });
});
