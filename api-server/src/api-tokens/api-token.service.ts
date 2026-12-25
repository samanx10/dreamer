import { hashTokenSecret } from '../auth/auth.tokens';
import { audit, type AuditMeta } from '../lib/audit';
import { ConflictError, NotFoundError, UnauthorizedError } from '../lib/errors';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { apiTokenHint, generateApiToken, isWellFormedApiToken } from './api-token.format';
import {
  API_SCOPES,
  MAX_ACTIVE_TOKENS_PER_USER,
  type ApiTokenContext,
  type ApiTokenSource,
  type PublicApiToken,
  type TokenGrant,
} from './api-token.types';
import type { ApiToken } from '../generated/prisma/client';
import type { AuthenticatedUser } from '../types/express';

const DAY_MS = 24 * 60 * 60 * 1000;
/** lastUsedAt is "about when", so a busy token costs one write per interval, not one per request. */
const LAST_USED_INTERVAL_MS = 5 * 60 * 1000;
/** Revoked rows are kept this long so a client still gets "revoked" instead of "unknown token". */
const REVOKED_RETENTION_MS = 30 * DAY_MS;

function knownScopes(stored: string[]) {
  return API_SCOPES.filter((scope) => stored.includes(scope));
}

function toPublicApiToken(token: ApiToken): PublicApiToken {
  return {
    id: token.id,
    name: token.name,
    hint: token.hint,
    scopes: knownScopes(token.scopes),
    source: token.source === 'cli' ? 'cli' : 'dashboard',
    expiresAt: token.expiresAt,
    lastUsedAt: token.lastUsedAt,
    createdAt: token.createdAt,
  };
}

function activeTokensOf(userId: string) {
  return { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] };
}

function tokenLimitError() {
  return new ConflictError(
    `You can have ${MAX_ACTIVE_TOKENS_PER_USER} active tokens. Revoke one you no longer use first.`,
    'API_TOKEN_LIMIT'
  );
}

/** Early answer for the CLI approval page; createApiToken enforces the limit for real. */
export async function assertCanCreateApiToken(userId: string): Promise<void> {
  if ((await prisma.apiToken.count({ where: activeTokensOf(userId) })) >= MAX_ACTIVE_TOKENS_PER_USER) throw tokenLimitError();
}

/** The raw token is in this return value and nowhere else: only its SHA-256 hash is stored. */
export async function createApiToken(
  userId: string,
  grant: TokenGrant,
  source: ApiTokenSource,
  meta: AuditMeta
): Promise<{ token: string; apiToken: PublicApiToken }> {
  const raw = generateApiToken();
  const now = Date.now();

  const created = await prisma.$transaction(async (tx) => {
    // Locks the user row, so parallel requests can't both pass the count below.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
    await tx.apiToken.deleteMany({ where: { userId, revokedAt: { lt: new Date(now - REVOKED_RETENTION_MS) } } });
    if ((await tx.apiToken.count({ where: activeTokensOf(userId) })) >= MAX_ACTIVE_TOKENS_PER_USER) throw tokenLimitError();

    return tx.apiToken.create({
      data: {
        userId,
        name: grant.name,
        tokenHash: hashTokenSecret(raw),
        hint: apiTokenHint(raw),
        scopes: grant.scopes,
        source,
        expiresAt: grant.expiresInDays === null ? null : new Date(now + grant.expiresInDays * DAY_MS),
      },
    });
  });

  await audit(userId, 'api_token.create', meta, {
    resourceType: 'api_token',
    resourceId: created.id,
    metadata: { name: created.name, scopes: grant.scopes, source, expiresAt: created.expiresAt?.toISOString() ?? null },
  });

  return { token: raw, apiToken: toPublicApiToken(created) };
}

/** Everything not revoked, expired ones included (the UI marks them). */
export async function listApiTokens(userId: string): Promise<PublicApiToken[]> {
  const tokens = await prisma.apiToken.findMany({ where: { userId, revokedAt: null }, orderBy: { createdAt: 'desc' } });
  return tokens.map(toPublicApiToken);
}

export async function revokeApiToken(tokenId: string, userId: string, meta: AuditMeta): Promise<void> {
  const { count } = await prisma.apiToken.updateMany({
    where: { id: tokenId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) throw new NotFoundError('Token not found', 'API_TOKEN_NOT_FOUND');
  await audit(userId, 'api_token.revoke', meta, { resourceType: 'api_token', resourceId: tokenId });
}

/**
 * Raw token -> who it belongs to and what it may do. Reads Postgres every
 * time, with no cache in front, so a revoke applies to the very next request.
 */
export async function authenticateApiToken(raw: string): Promise<{ user: AuthenticatedUser; apiToken: ApiTokenContext }> {
  const invalid = () => new UnauthorizedError('Invalid API token', 'API_TOKEN_INVALID');
  if (!isWellFormedApiToken(raw)) throw invalid();

  const token = await prisma.apiToken.findUnique({
    where: { tokenHash: hashTokenSecret(raw) },
    include: { user: { select: { id: true, email: true, isActive: true } } },
  });
  if (!token || !token.user.isActive) throw invalid();
  if (token.revokedAt) throw new UnauthorizedError('This API token was revoked', 'API_TOKEN_REVOKED');
  if (token.expiresAt && token.expiresAt <= new Date()) {
    throw new UnauthorizedError('This API token has expired', 'API_TOKEN_EXPIRED');
  }

  touchLastUsed(token);
  return {
    user: { id: token.user.id, email: token.user.email },
    apiToken: { id: token.id, name: token.name, scopes: knownScopes(token.scopes), expiresAt: token.expiresAt },
  };
}

/** Not awaited: bookkeeping must not slow down or fail the request. */
function touchLastUsed(token: ApiToken): void {
  const stale = new Date(Date.now() - LAST_USED_INTERVAL_MS);
  if (token.lastUsedAt && token.lastUsedAt > stale) return;
  prisma.apiToken
    .updateMany({
      // Repeats the condition so parallel requests don't all write.
      where: { id: token.id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: stale } }] },
      data: { lastUsedAt: new Date() },
    })
    .catch((err: unknown) => logger.warn('Could not record API token use', { apiTokenId: token.id, err }));
}
