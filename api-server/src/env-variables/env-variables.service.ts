import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import { audit, type AuditMeta } from '../lib/audit';
import { AppError, ConflictError, NotFoundError, TooManyRequestsError } from '../lib/errors';
import { decryptFromColumn, encryptForColumn } from '../lib/crypto';
import { assertProjectOwnership } from '../projects/project.service';
import { MASKED_VALUE } from './env-variables.types';
import type { CreateEnvVariableInput, PublicEnvVariable, UpdateEnvVariableInput } from './env-variables.types';
import type { EnvironmentTarget, EnvVariable } from '../generated/prisma/client';

/**
 * SECURITY: decrypts only when safe to show in a list (isSecret: false).
 * A genuinely secret value is never decrypted here — only in
 * revealEnvVariable(), which is rate-limited and audited as the one path
 * that returns a real secret to the client.
 */
function toPublicEnvVariable(envVar: EnvVariable): PublicEnvVariable {
  return {
    id: envVar.id,
    projectId: envVar.projectId,
    key: envVar.key,
    value: envVar.isSecret ? null : decryptFromColumn({ value: envVar.value, iv: envVar.iv }),
    maskedValue: MASKED_VALUE,
    isSecret: envVar.isSecret,
    environments: envVar.environments,
    description: envVar.description,
    createdAt: envVar.createdAt,
    updatedAt: envVar.updatedAt,
  };
}

/**
 * EnvVariable has no userId of its own — ownership flows EnvVariable →
 * Project → User. Scoping by userId in the WHERE clause itself (not "fetch
 * then compare") is what keeps this IDOR-safe.
 */
async function findOwnedEnvVariable(envVariableId: string, userId: string): Promise<EnvVariable> {
  const envVar = await prisma.envVariable.findFirst({
    where: { id: envVariableId, project: { userId, deletedAt: null } },
  });
  if (!envVar) throw new NotFoundError('Environment variable not found', 'ENV_VARIABLE_NOT_FOUND');
  return envVar;
}

export async function listEnvVariablesForProject(
  projectId: string,
  userId: string,
  environment?: EnvironmentTarget
): Promise<PublicEnvVariable[]> {
  await assertProjectOwnership(projectId, userId);

  const envVars = await prisma.envVariable.findMany({
    where: {
      projectId,
      ...(environment ? { environments: { has: environment } } : {}),
    },
    orderBy: { key: 'asc' },
  });

  return envVars.map(toPublicEnvVariable);
}

export async function createEnvVariable(
  projectId: string,
  userId: string,
  input: CreateEnvVariableInput,
  meta: AuditMeta
): Promise<PublicEnvVariable> {
  await assertProjectOwnership(projectId, userId);

  const { value, iv } = encryptForColumn(input.value);

  try {
    const envVar = await prisma.envVariable.create({
      data: {
        projectId,
        key: input.key,
        value,
        iv,
        environments: input.environments,
        isSecret: input.isSecret,
        description: input.description,
      },
    });

    await audit(userId, 'env_variable.create', meta, {
      resourceType: 'env_variable',
      resourceId: envVar.id,
      metadata: { projectId, key: input.key }, // the KEY is fine to log — the VALUE never is
    });

    return toPublicEnvVariable(envVar);
  } catch (err) {
    // @@unique([projectId, key]) — Prisma error code P2002 on a duplicate key
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      throw new ConflictError(
        `An environment variable named "${input.key}" already exists for this project`,
        'ENV_VARIABLE_KEY_TAKEN'
      );
    }
    throw err;
  }
}

export async function updateEnvVariable(
  envVariableId: string,
  userId: string,
  input: UpdateEnvVariableInput,
  meta: AuditMeta
): Promise<PublicEnvVariable> {
  const existing = await findOwnedEnvVariable(envVariableId, userId);

  const valuePatch = input.value !== undefined ? encryptForColumn(input.value) : undefined;

  const envVar = await prisma.envVariable.update({
    where: { id: existing.id },
    data: {
      ...(valuePatch ? { value: valuePatch.value, iv: valuePatch.iv } : {}),
      environments: input.environments,
      isSecret: input.isSecret,
      description: input.description,
    },
  });

  await audit(userId, 'env_variable.update', meta, {
    resourceType: 'env_variable',
    resourceId: envVar.id,
    metadata: { projectId: envVar.projectId, key: envVar.key, valueChanged: Boolean(valuePatch) },
  });

  return toPublicEnvVariable(envVar);
}

export async function deleteEnvVariable(envVariableId: string, userId: string, meta: AuditMeta): Promise<void> {
  const existing = await findOwnedEnvVariable(envVariableId, userId);

  await prisma.envVariable.delete({ where: { id: existing.id } });

  await audit(userId, 'env_variable.delete', meta, {
    resourceType: 'env_variable',
    resourceId: existing.id,
    metadata: { projectId: existing.projectId, key: existing.key },
  });
}

// Per user+project reveal budget, on top of the per-IP route limiter: a
// stolen session spread across many IPs still can't sweep a project's
// secrets faster than this.
export const REVEAL_QUOTA_MAX = 30;
export const REVEAL_QUOTA_WINDOW_MS = 15 * 60 * 1000;

// INCR and the expiry in ONE atomic script: there is no moment where the
// counter exists without a TTL (which would lock the user out for good).
// Sets the expiry whenever the key has none, so a key left TTL-less by
// anything else heals on the next call. Plain EVAL — works on any Redis
// version, unlike PEXPIRE's NX flag (Redis 7+).
const REVEAL_QUOTA_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
`;

/**
 * Counts one reveal against `rl:reveal:{userId}:{projectId}` and throws a
 * 429 once the window's budget is spent. Fails CLOSED: if Redis can't be
 * reached the reveal is refused (503) — this guards plaintext secrets, so
 * "can't count" must not mean "unlimited". The first throttled attempt in
 * a window is audit-logged (only the first, so a script hammering the
 * endpoint can't turn this into unbounded AuditLog writes).
 */
export async function assertRevealQuota(
  userId: string,
  projectId: string,
  meta: AuditMeta,
  envVariableId: string
): Promise<void> {
  let count: number;
  try {
    count = Number(await redis.eval(REVEAL_QUOTA_SCRIPT, 1, `rl:reveal:${userId}:${projectId}`, REVEAL_QUOTA_WINDOW_MS));
  } catch (err) {
    logger.error('Reveal quota check failed — refusing reveal', { userId, projectId, err });
    throw new AppError(503, 'REVEAL_QUOTA_UNAVAILABLE', 'Revealing secrets is temporarily unavailable. Please try again shortly.');
  }

  if (count <= REVEAL_QUOTA_MAX) return;

  if (count === REVEAL_QUOTA_MAX + 1) {
    await audit(userId, 'env_variable.reveal_throttled', meta, {
      resourceType: 'env_variable',
      resourceId: envVariableId,
      metadata: { projectId, limit: REVEAL_QUOTA_MAX, windowMs: REVEAL_QUOTA_WINDOW_MS },
    }).catch((err) => logger.error('Failed to audit reveal throttle', { userId, projectId, err }));
  }

  throw new TooManyRequestsError(
    'Too many secrets revealed for this project. Please try again later.',
    'REVEAL_RATE_LIMITED'
  );
}

/**
 * SECURITY: the one path that ever returns a real secret value to the
 * client. Rate-limited twice — per IP at the route level and per
 * user+project here (assertRevealQuota, after the ownership check, so an
 * unknown id never touches the quota) — and audited here: "who revealed
 * which secret, and when" is what the audit log exists to answer.
 */
export async function revealEnvVariable(
  envVariableId: string,
  userId: string,
  meta: AuditMeta
): Promise<{ value: string }> {
  const existing = await findOwnedEnvVariable(envVariableId, userId);
  await assertRevealQuota(userId, existing.projectId, meta, existing.id);

  const value = decryptFromColumn({ value: existing.value, iv: existing.iv });

  await audit(userId, 'env_variable.reveal', meta, {
    resourceType: 'env_variable',
    resourceId: existing.id,
    metadata: { projectId: existing.projectId, key: existing.key },
  });

  return { value };
}