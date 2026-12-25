import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { ApiScope } from '@api/api-tokens/api-token.types';
import { generateApiToken } from '@api/api-tokens/api-token.format';
import {
  isSessionOnly,
  listRoutes,
  recordMountPaths,
  routeKey,
  scopesOf,
  type RegisteredRoute,
} from '../../../api-server/scripts/api-reference/route-inventory';
import { createPrismaMock } from '../../mocks/prisma.mock';
import { createBuildQueueMock, createRedisMock } from '../../mocks/singletons.mock';

const prismaMock = createPrismaMock();
const redisMock = createRedisMock();
// What rate-limit-redis expects back: a script hash, then [hits, ms until reset].
redisMock.call.mockImplementation(async (command: string) => (command === 'SCRIPT' ? 'sha' : [1, 60_000]));
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock, createResilientRedisClient: () => redisMock }));
vi.mock('@api/lib/queue', () => ({ buildQueue: createBuildQueueMock(), createQueueConnection: () => redisMock }));

/**
 * Routes that need no credentials. A route that is neither here, nor behind
 * requireAuth, nor in token-api.routes.ts fails this file. Add one only when
 * it really is meant for the whole internet.
 */
const PUBLIC_ROUTES = [
  'GET /health',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'GET /api/auth/setup-status',
  'POST /api/auth/refresh',
  'POST /api/auth/setup',
  'POST /api/cli/login',
  'POST /api/cli/login/token',
  'POST /api/webhooks/github',
];

/** What tokens can reach, spelled out so that widening it shows up in review. */
const TOKEN_ROUTES: Record<string, ApiScope[]> = {
  'GET /api/cli/whoami': ['projects:read', 'deployments:read', 'deployments:write', 'env:read', 'env:reveal'],
  'GET /api/projects': ['projects:read'],
  'GET /api/projects/:projectId': ['projects:read'],
  'GET /api/projects/:projectId/deployments': ['deployments:read'],
  'POST /api/projects/:projectId/deployments': ['deployments:write'],
  'GET /api/deployments/:deploymentId': ['deployments:read'],
  'GET /api/deployments/:deploymentId/logs': ['deployments:read'],
  'POST /api/deployments/:deploymentId/rollback': ['deployments:write'],
  'POST /api/deployments/:deploymentId/promote': ['deployments:write'],
  'POST /api/deployments/:deploymentId/stop': ['deployments:write'],
  'GET /api/projects/:projectId/env-variables': ['env:read'],
  'POST /api/env-variables/:envVariableId/reveal': ['env:reveal'],
};

const ALL_SCOPES: ApiScope[] = ['projects:read', 'deployments:read', 'deployments:write', 'env:read', 'env:reveal'];
const ID = '7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11';
const RAW = generateApiToken();

let app: Express;
let routes: RegisteredRoute[];

function tokenWith(scopes: ApiScope[], overrides: Record<string, unknown> = {}) {
  prismaMock.apiToken.findUnique.mockResolvedValue({
    id: 'token-1',
    userId: 'user-1',
    name: 'CI',
    scopes,
    revokedAt: null,
    expiresAt: null,
    lastUsedAt: new Date(),
    user: { id: 'user-1', email: 'ada@example.com', isActive: true },
    ...overrides,
  });
}

function send(route: Pick<RegisteredRoute, 'method' | 'path'>, credential = RAW) {
  const url = route.path.replace(/:\w+/g, ID);
  return request(app)
    [route.method.toLowerCase() as 'get'](url)
    .set('Authorization', `Bearer ${credential}`);
}

const isPublic = (route: RegisteredRoute) => PUBLIC_ROUTES.includes(routeKey(route));

beforeAll(async () => {
  recordMountPaths();
  ({ app } = await import('@api/app'));
  routes = listRoutes(app);
});

beforeEach(() => {
  vi.clearAllMocks();
  tokenWith([]);
});

describe('route inventory', () => {
  it('sees the whole app', () => {
    expect(routes.length).toBeGreaterThan(60);
    // If a source file registers a route this walk can't see, the proof below is worthless.
    const appSource = readFileSync(fileURLToPath(new URL('../../../api-server/src/app.ts', import.meta.url)), 'utf8');
    for (const [, mount] of appSource.matchAll(/app\.use\('(\/api\/[\w/-]+)'/g)) {
      expect(routes.some((route) => route.path.startsWith(mount!)), mount).toBe(true);
    }
  });

  it('has only the known public routes', () => {
    const open = routes.filter((route) => !isSessionOnly(route) && !scopesOf(route)).map(routeKey);
    expect(open.sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('opens exactly the declared routes to tokens', () => {
    const declared = Object.fromEntries(routes.filter(scopesOf).map((route) => [routeKey(route), scopesOf(route)]));
    expect(declared).toEqual(TOKEN_ROUTES);
  });
});

describe('a token without scopes', () => {
  it('is refused by every route that needs credentials', async () => {
    const wrong: string[] = [];
    for (const route of routes.filter((r) => !isPublic(r))) {
      const res = await send(route);
      const expected = TOKEN_ROUTES[routeKey(route)] ? 'INSUFFICIENT_SCOPE' : 'API_TOKEN_NOT_ALLOWED';
      if (res.status !== 403 || res.body.code !== expected) wrong.push(`${routeKey(route)} -> ${res.status} ${res.body.code}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('a token with every scope', () => {
  it('is still refused by every route that did not declare one', async () => {
    tokenWith(ALL_SCOPES);
    const wrong: string[] = [];
    for (const route of routes.filter((r) => !isPublic(r) && !TOKEN_ROUTES[routeKey(r)])) {
      const res = await send(route);
      if (res.status !== 403 || res.body.code !== 'API_TOKEN_NOT_ALLOWED') wrong.push(`${routeKey(route)} -> ${res.status} ${res.body.code}`);
    }
    expect(wrong).toEqual([]);
  });

  it('is refused under other spellings of the scheme and path', async () => {
    tokenWith(ALL_SCOPES);
    for (const path of ['/api/tokens/', '/API/TOKENS', '/api//tokens', '/api/auth/me/']) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${RAW}`);
      expect([403, 404], path).toContain(res.status);
    }
    const lowercase = await request(app).get('/api/projects').set('Authorization', `bearer ${RAW}`);
    expect(lowercase.status).toBe(401);
  });
});

describe('each scope', () => {
  it('opens only its own routes', async () => {
    for (const scope of ALL_SCOPES) {
      tokenWith(ALL_SCOPES.filter((other) => other !== scope));
      for (const [key, scopes] of Object.entries(TOKEN_ROUTES)) {
        if (scopes.length > 1 || scopes[0] !== scope) continue;
        const [method, path] = key.split(' ') as [string, string];
        const res = await send({ method, path });
        expect(res.body.code, `${key} without ${scope}`).toBe('INSUFFICIENT_SCOPE');
      }
    }
  });

  it('lets a request through with the right one', async () => {
    tokenWith(['projects:read']);
    prismaMock.user.findUnique.mockResolvedValue({ id: 'user-1', name: 'Ada', email: 'ada@example.com' });
    const res = await send({ method: 'GET', path: '/api/cli/whoami' });
    expect(res.status).toBe(200);
    expect(res.body.token).toMatchObject({ name: 'CI', scopes: ['projects:read'] });
  });

  it('drops scopes this version does not know', async () => {
    tokenWith(['admin' as ApiScope]);
    expect((await send({ method: 'GET', path: '/api/cli/whoami' })).body.code).toBe('INSUFFICIENT_SCOPE');
  });
});

describe('token routes and their session twins', () => {
  it('run the same validation and handler', () => {
    for (const route of routes.filter(scopesOf)) {
      const twin = routes.find((other) => routeKey(other) === routeKey(route) && !scopesOf(other));
      if (routeKey(route) === 'GET /api/cli/whoami') {
        expect(twin).toBeUndefined();
        continue;
      }
      expect(twin, `${routeKey(route)} has no session route`).toBeDefined();
      const schemas = (r: RegisteredRoute) => r.chain.flatMap((h) => ('schema' in h ? [h.schema] : []));
      expect(route.chain.at(-1), routeKey(route)).toBe(twin!.chain.at(-1));
      expect(schemas(route), routeKey(route)).toEqual(schemas(twin!));
      // The twin's own limiters must apply here too; tokens may have more on top.
      for (const handler of twin!.chain.filter((h) => 'limit' in h)) expect(route.chain, routeKey(route)).toContain(handler);
    }
  });

  it('leave signed-in sessions alone', async () => {
    prismaMock.project.findMany.mockResolvedValue([]);
    const { signAccessToken } = await import('@api/auth/auth.tokens');
    const session = signAccessToken({ sub: 'user-1', email: 'ada@example.com' } as never);
    const res = await send({ method: 'GET', path: '/api/projects' }, session);
    expect(res.body.code).not.toBe('INSUFFICIENT_SCOPE');
    expect(res.body.code).not.toBe('API_TOKEN_NOT_ALLOWED');
    expect(prismaMock.apiToken.findUnique).not.toHaveBeenCalled();
  });
});

describe('live updates socket', () => {
  it('does not accept an API token', async () => {
    const { verifyAccessToken } = await import('@api/auth/auth.tokens');
    // socket.server.ts authenticates handshakes with exactly this function.
    expect(() => verifyAccessToken(RAW)).toThrow();
  });
});

describe('bad tokens', () => {
  const get = () => send({ method: 'GET', path: '/api/cli/whoami' });

  it.each([
    ['unknown', () => prismaMock.apiToken.findUnique.mockResolvedValue(null), 'API_TOKEN_INVALID'],
    ['revoked', () => tokenWith(ALL_SCOPES, { revokedAt: new Date() }), 'API_TOKEN_REVOKED'],
    ['expired', () => tokenWith(ALL_SCOPES, { expiresAt: new Date(Date.now() - 1) }), 'API_TOKEN_EXPIRED'],
    [
      'of a disabled account',
      () => tokenWith(ALL_SCOPES, { user: { id: 'user-1', email: 'ada@example.com', isActive: false } }),
      'API_TOKEN_INVALID',
    ],
  ])('%s -> 401', async (_name, arrange, code) => {
    arrange();
    const res = await get();
    expect(res.status).toBe(401);
    expect(res.body.code).toBe(code);
  });

  it('malformed ones never reach the database', async () => {
    const res = await send({ method: 'GET', path: '/api/cli/whoami' }, `${RAW.slice(0, -1)}${RAW.endsWith('0') ? '1' : '0'}`);
    expect(res.body.code).toBe('API_TOKEN_INVALID');
    expect(prismaMock.apiToken.findUnique).not.toHaveBeenCalled();
  });
});
