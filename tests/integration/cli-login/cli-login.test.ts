import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock } from '../../mocks/prisma.mock';

const prismaMock = createPrismaMock();
/** Just enough Redis: SET with EX/NX, GET, DEL, and the take-once script. */
const store = new Map<string, string>();
const redisFake = {
  set: vi.fn(async (key: string, value: string, ...args: unknown[]) => {
    if (args.includes('NX') && store.has(key)) return null;
    store.set(key, value);
    return 'OK';
  }),
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  del: vi.fn(async (key: string) => Number(store.delete(key))),
  eval: vi.fn(async (_script: string, _count: number, key: string) => {
    const value = store.get(key) ?? null;
    store.delete(key);
    return value;
  }),
};
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisFake }));

const login = await import('@api/cli-login/cli-login.service');

const meta = { ipAddress: '203.0.113.4', userAgent: 'test' };
const grant = { name: 'Laptop', scopes: ['projects:read' as const], expiresInDays: 90 };
const typed = (code: string) => code.replace('-', '');

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  prismaMock.apiToken.count.mockResolvedValue(0);
  prismaMock.apiToken.create.mockImplementation(async ({ data }: any) => ({ id: 'token-1', createdAt: new Date(), lastUsedAt: null, ...data }));
});

describe('CLI sign-in', () => {
  it('hands out the token once, only after approval', async () => {
    const started = await login.startCliLogin('laptop', '203.0.113.4');
    expect(await login.pollCliLogin(started.deviceCode, meta)).toEqual({ status: 'pending' });

    await login.approveCliLogin(typed(started.userCode), 'user-1', grant, meta);
    expect(prismaMock.apiToken.create).not.toHaveBeenCalled();

    const polls = await Promise.all([login.pollCliLogin(started.deviceCode, meta), login.pollCliLogin(started.deviceCode, meta)]);
    expect(polls.filter((poll) => poll.status === 'approved')).toHaveLength(1);
    expect(prismaMock.apiToken.create).toHaveBeenCalledOnce();
    expect(prismaMock.apiToken.create.mock.calls[0]![0].data).toMatchObject({ userId: 'user-1', source: 'cli', scopes: ['projects:read'] });
    expect(await login.pollCliLogin(started.deviceCode, meta)).toEqual({ status: 'expired' });
  });

  it('keeps the device code out of Redis and the user code out of the link', async () => {
    const started = await login.startCliLogin('laptop', undefined);
    expect(JSON.stringify([...store])).not.toContain(started.deviceCode);
    expect(started.verificationUrl).not.toContain(typed(started.userCode));
    expect(started.verificationUrl).not.toContain(started.userCode);
  });

  it('the short code cannot collect the token', async () => {
    const started = await login.startCliLogin('laptop', undefined);
    await login.approveCliLogin(typed(started.userCode), 'user-1', grant, meta);
    expect(await login.pollCliLogin(started.userCode, meta)).toEqual({ status: 'expired' });
    expect(await login.pollCliLogin(typed(started.userCode), meta)).toEqual({ status: 'expired' });
  });

  it('takes the first answer only', async () => {
    const started = await login.startCliLogin('laptop', undefined);
    const code = typed(started.userCode);
    const answers = await Promise.allSettled([
      login.denyCliLogin(code, 'user-1', meta),
      login.approveCliLogin(code, 'user-2', grant, meta),
    ]);
    expect(answers.filter((answer) => answer.status === 'fulfilled')).toHaveLength(1);
    await expect(login.approveCliLogin(code, 'user-2', grant, meta)).rejects.toMatchObject({ code: 'CLI_LOGIN_NOT_FOUND' });
  });

  it('reports a refusal', async () => {
    const started = await login.startCliLogin('laptop', undefined);
    await login.denyCliLogin(typed(started.userCode), 'user-1', meta);
    expect(await login.pollCliLogin(started.deviceCode, meta)).toEqual({ status: 'denied' });
  });

  it('tells the person whether the request comes from their own network', async () => {
    const started = await login.startCliLogin('laptop', '203.0.113.4');
    expect(await login.getCliLoginRequest(typed(started.userCode), '203.0.113.4')).toMatchObject({ deviceName: 'laptop', sameAddress: true });
    expect(await login.getCliLoginRequest(typed(started.userCode), '198.51.100.9')).toMatchObject({ sameAddress: false });
  });
});
