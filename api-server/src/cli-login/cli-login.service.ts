import crypto from 'node:crypto';
import { hashTokenSecret } from '../auth/auth.tokens';
import { assertCanCreateApiToken, createApiToken } from '../api-tokens/api-token.service';
import type { PublicApiToken, TokenGrant } from '../api-tokens/api-token.types';
import { audit, type AuditMeta } from '../lib/audit';
import { env } from '../lib/env';
import { AppError, NotFoundError } from '../lib/errors';
import { redis } from '../lib/redis';
import {
  CLI_LOGIN_POLL_SECONDS,
  CLI_LOGIN_TTL_SECONDS,
  USER_CODE_ALPHABET,
  USER_CODE_LENGTH,
  type PublicCliLoginRequest,
} from './cli-login.types';

/**
 * Browser approval for `dreamer login` (the shape of RFC 8628):
 *
 *   CLI      start  -> a secret device code (kept by the CLI) + a short user code (shown to the person)
 *   browser  signed-in person types the user code, sees which device asks, picks scopes, approves
 *   CLI      polls with the device code -> receives the token, once
 *
 * The short code only finds the request; it can't fetch the token. The token
 * is created when the CLI collects it, so a raw token is never stored, not
 * even in Redis. Everything here expires by itself after 10 minutes.
 */
interface LoginRequest {
  userCode: string;
  deviceName: string;
  ipAddress: string | null;
  requestedAt: string;
}

type Decision = { approved: false } | { approved: true; userId: string; grant: TokenGrant };

const requestKey = (deviceHash: string) => `cli-login:request:${deviceHash}`;
const decisionKey = (deviceHash: string) => `cli-login:decision:${deviceHash}`;
const userCodeKey = (userCode: string) => `cli-login:code:${userCode}`;

// Read and delete in one step, so two polls can't both collect the token.
// Plain EVAL rather than GETDEL, which needs Redis 6.2.
const TAKE_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if value then redis.call('DEL', KEYS[1]) end
return value
`;

function randomUserCode(): string {
  let code = '';
  for (let i = 0; i < USER_CODE_LENGTH; i++) code += USER_CODE_ALPHABET[crypto.randomInt(USER_CODE_ALPHABET.length)];
  return code;
}

export async function startCliLogin(deviceName: string, ipAddress: string | undefined) {
  const deviceCode = crypto.randomBytes(32).toString('base64url');
  const deviceHash = hashTokenSecret(deviceCode);

  let userCode = randomUserCode();
  for (let attempt = 0; ; attempt++) {
    // NX: never take over a code someone else is about to approve.
    if (await redis.set(userCodeKey(userCode), deviceHash, 'EX', CLI_LOGIN_TTL_SECONDS, 'NX')) break;
    if (attempt === 4) throw new AppError(503, 'CLI_LOGIN_UNAVAILABLE', 'Could not start a sign-in. Try again.');
    userCode = randomUserCode();
  }

  const request: LoginRequest = { userCode, deviceName, ipAddress: ipAddress ?? null, requestedAt: new Date().toISOString() };
  await redis.set(requestKey(deviceHash), JSON.stringify(request), 'EX', CLI_LOGIN_TTL_SECONDS);

  return {
    deviceCode,
    userCode: `${userCode.slice(0, 4)}-${userCode.slice(4)}`,
    // Deliberately without the code in it: the person has to read it off their
    // own terminal, which a link sent by someone else can't do for them.
    verificationUrl: new URL('/dashboard/cli', env.FRONTEND_URL).toString(),
    expiresInSeconds: CLI_LOGIN_TTL_SECONDS,
    pollIntervalSeconds: CLI_LOGIN_POLL_SECONDS,
  };
}

async function findRequest(userCode: string): Promise<{ deviceHash: string; request: LoginRequest }> {
  const deviceHash = await redis.get(userCodeKey(userCode));
  const stored = deviceHash && (await redis.get(requestKey(deviceHash)));
  if (!deviceHash || !stored) {
    throw new NotFoundError('That code has expired or is not valid. Run dreamer login again.', 'CLI_LOGIN_NOT_FOUND');
  }
  return { deviceHash, request: JSON.parse(stored) as LoginRequest };
}

export async function getCliLoginRequest(userCode: string, viewerIp: string | undefined): Promise<PublicCliLoginRequest> {
  const { request } = await findRequest(userCode);
  return {
    deviceName: request.deviceName,
    ipAddress: request.ipAddress,
    sameAddress: request.ipAddress !== null && request.ipAddress === viewerIp,
    requestedAt: request.requestedAt,
    expiresAt: new Date(new Date(request.requestedAt).getTime() + CLI_LOGIN_TTL_SECONDS * 1000).toISOString(),
  };
}

async function decide(userCode: string, userId: string, decision: Decision, meta: AuditMeta): Promise<void> {
  const { deviceHash, request } = await findRequest(userCode);
  // NX: the first decision wins, a second one (another tab, another user) is refused.
  const recorded = await redis.set(decisionKey(deviceHash), JSON.stringify(decision), 'EX', CLI_LOGIN_TTL_SECONDS, 'NX');
  await redis.del(userCodeKey(userCode));
  if (!recorded) throw new NotFoundError('That sign-in was already answered. Run dreamer login again.', 'CLI_LOGIN_NOT_FOUND');

  await audit(userId, decision.approved ? 'cli_login.approve' : 'cli_login.deny', meta, {
    metadata: { deviceName: request.deviceName, deviceIp: request.ipAddress },
  });
}

export async function approveCliLogin(userCode: string, userId: string, grant: TokenGrant, meta: AuditMeta): Promise<void> {
  await assertCanCreateApiToken(userId);
  await decide(userCode, userId, { approved: true, userId, grant }, meta);
}

export async function denyCliLogin(userCode: string, userId: string, meta: AuditMeta): Promise<void> {
  await decide(userCode, userId, { approved: false }, meta);
}

export type CliLoginPoll =
  | { status: 'pending' | 'denied' | 'expired' }
  | { status: 'approved'; token: string; apiToken: PublicApiToken };

export async function pollCliLogin(deviceCode: string, meta: AuditMeta): Promise<CliLoginPoll> {
  const deviceHash = hashTokenSecret(deviceCode);
  if (!(await redis.get(requestKey(deviceHash)))) return { status: 'expired' };

  const stored = (await redis.eval(TAKE_SCRIPT, 1, decisionKey(deviceHash))) as string | null;
  if (!stored) return { status: 'pending' };

  await redis.del(requestKey(deviceHash));
  const decision = JSON.parse(stored) as Decision;
  if (!decision.approved) return { status: 'denied' };
  return { status: 'approved', ...(await createApiToken(decision.userId, decision.grant, 'cli', meta)) };
}
