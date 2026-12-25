import '../../setup/test-env';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';
import { installDeploymentStore } from '../../mocks/deployment-store';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
let deliver: (raw: string) => void;
const subscriber = {
  on: (_event: string, handler: (channel: string, raw: string) => void) => void (deliver = (raw) => handler('user-events', raw)),
  subscribe: vi.fn().mockResolvedValue(1),
};
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock, createResilientRedisClient: () => subscriber }));
vi.mock('@api/deployments/deployment.service', () => ({
  assertDeploymentOwnership: vi.fn().mockRejectedValue(new Error('not yours')),
}));

const { claimTransition } = await import('@api/deployments/deployment-state');
const { startUserEventRelay, userRoomFor } = await import('@api/realtime/user-events');
const { createSocketServer } = await import('@api/realtime/socket.server');
const { signAccessToken } = await import('@api/auth/auth.tokens');
// The dashboard's own client, against the real server.
const { io: connect } = await import('../../../frontend/node_modules/socket.io-client');

let store: ReturnType<typeof installDeploymentStore>;
const published = () =>
  redisMock.publish.mock.calls.filter(([channel]) => channel === 'user-events').map(([, raw]) => JSON.parse(raw));

beforeEach(() => {
  vi.clearAllMocks();
  store = installDeploymentStore(prismaMock);
  store.addProject({ id: 'project-1', userId: 'owner' });
  redisMock.publish.mockResolvedValue(1);
});

describe('claimTransition announces changes to the project owner', () => {
  it('publishes the new status once', async () => {
    store.addDeployment({ id: 'dep', status: 'QUEUED', triggeredBy: 'webhook' });
    await claimTransition('dep', ['QUEUED'], 'LAUNCHING');
    await vi.waitFor(() => expect(published()).toHaveLength(1));
    expect(published()[0]).toEqual({
      userId: 'owner',
      event: 'deployment',
      data: { projectId: 'project-1', deploymentId: 'dep', status: 'LAUNCHING', url: null, triggeredBy: 'webhook' },
    });
  });

  it('includes changes made by nested claims, only after the transaction has committed', async () => {
    store.addDeployment({ id: 'new', status: 'UPLOADING' });
    store.addDeployment({ id: 'old', status: 'RUNNING' });
    let duringTx = -1;
    await claimTransition('new', ['UPLOADING'], 'RUNNING', {}, {
      onClaimed: async (tx) => {
        await claimTransition('old', ['RUNNING'], 'READY', {}, { tx });
        await new Promise((r) => setTimeout(r, 10));
        duringTx = published().length;
      },
    });
    expect(duringTx).toBe(0);
    await vi.waitFor(() => expect(published()).toHaveLength(2));
    expect(published().map((m) => [m.data.deploymentId, m.data.status])).toEqual([['new', 'RUNNING'], ['old', 'READY']]);
  });

  it('says nothing when the claim is lost or the transaction rolls back', async () => {
    store.addDeployment({ id: 'dep', status: 'STOPPED' });
    store.addDeployment({ id: 'dep2', status: 'QUEUED' });
    expect(await claimTransition('dep', ['QUEUED'], 'LAUNCHING')).toBeNull();
    await expect(
      claimTransition('dep2', ['QUEUED'], 'LAUNCHING', {}, { onClaimed: async () => { throw new Error('rollback'); } })
    ).rejects.toThrow('rollback');
    await new Promise((r) => setTimeout(r, 20));
    expect(published()).toEqual([]);
  });

  it('a failing or hanging Redis neither fails nor delays the transition', async () => {
    store.addDeployment({ id: 'dep', status: 'QUEUED' });
    redisMock.publish.mockRejectedValueOnce(new Error('redis down'));
    expect((await claimTransition('dep', ['QUEUED'], 'LAUNCHING'))?.status).toBe('LAUNCHING');
    redisMock.publish.mockReturnValue(new Promise(() => undefined));
    expect((await claimTransition('dep', ['LAUNCHING'], 'BUILDING'))?.status).toBe('BUILDING');
  });
});

describe('relay and rooms', () => {
  let http: HttpServer;
  let server: ReturnType<typeof createSocketServer>;
  const clients: Array<{ disconnect: () => unknown }> = [];

  beforeEach(async () => {
    http = createServer();
    server = createSocketServer(http);
    startUserEventRelay(server);
    await new Promise<void>((r) => http.listen(0, r));
  });
  afterEach(async () => {
    clients.splice(0).forEach((c) => c.disconnect());
    await server.close();
  });

  async function client(token: string | undefined, extra: Record<string, unknown> = {}) {
    const socket = connect(`http://localhost:${(http.address() as AddressInfo).port}`, {
      auth: { token, ...extra },
      query: { userId: 'victim' },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    clients.push(socket);
    const events: unknown[] = [];
    socket.on('deployment', (e: unknown) => events.push(e));
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', resolve);
      socket.on('connect_error', reject);
    });
    return { socket, events };
  }
  const change = { projectId: 'p', deploymentId: 'd', status: 'BUILDING', url: null, triggeredBy: 'webhook' };

  it("only the owner's sockets get the event, whatever a client asks for", async () => {
    const victimA = await client(signAccessToken('victim', 'v@example.com'));
    const victimB = await client(signAccessToken('victim', 'v@example.com'));
    const other = await client(signAccessToken('other', 'o@example.com'), { userId: 'victim', room: userRoomFor('victim') });
    for (const name of ['subscribe', 'join', 'user:join', 'unsubscribe']) other.socket.emit(name, userRoomFor('victim'));
    await new Promise((r) => setTimeout(r, 50));

    deliver(JSON.stringify({ userId: 'victim', event: 'deployment', data: change }));
    await vi.waitFor(() => expect([victimA.events, victimB.events]).toEqual([[change], [change]]));
    await new Promise((r) => setTimeout(r, 50));
    expect(other.events).toEqual([]);
  });

  it('refuses a socket without a valid token', async () => {
    await expect(client(undefined)).rejects.toThrow('UNAUTHORIZED');
    await expect(client('forged')).rejects.toThrow('UNAUTHORIZED');
  });
});
