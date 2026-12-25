import '../../setup/test-env';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mergeFirstPage } from '../../../frontend/lib/deployment-list';
import { mergeLogs } from '../../../frontend/lib/log-lines';
import type { Deployment, LogLine } from '../../../frontend/lib/dashboard-types';

const row = (id: string, minute: number, status = 'READY') =>
  ({ id, status, createdAt: `2026-12-25T10:${String(minute).padStart(2, '0')}:00.000Z` }) as unknown as Deployment;
const ids = (page: { deployments: Deployment[] }) => page.deployments.map((d) => d.id);

describe('mergeFirstPage', () => {
  it('adds a new deployment, updates rows and keeps the pages already loaded', () => {
    const current = { deployments: [row('c', 3, 'RUNNING'), row('b', 2), row('a', 1)], nextCursor: 'a' };
    const next = mergeFirstPage(current, { deployments: [row('d', 4, 'RUNNING'), row('c', 3)], nextCursor: 'c' });
    expect(ids(next)).toEqual(['d', 'c', 'b', 'a']);
    expect(next.deployments[1]!.status).toBe('READY');
    expect(next.nextCursor).toBe('a');
  });

  it('drops a row that stopped matching the filters', () => {
    const current = { deployments: [row('c', 3), row('b', 2), row('a', 1)], nextCursor: null };
    expect(ids(mergeFirstPage(current, { deployments: [row('c', 3), row('a', 1)], nextCursor: 'a' }))).toEqual(['c', 'a']);
  });

  it('is the whole list when there is only one page', () => {
    const current = { deployments: [row('b', 2), row('a', 1)], nextCursor: null };
    expect(mergeFirstPage(current, { deployments: [], nextCursor: null })).toEqual({ deployments: [], nextCursor: null });
  });
});

describe('mergeLogs', () => {
  const log = (id: string, sequence: number) => ({ id, sequence, message: id }) as unknown as LogLine;

  it('shows a line once when the API and the socket both deliver it', () => {
    const first = [log('1', 1), log('2', 2)];
    expect(mergeLogs(first, [log('2', 2)])).toBe(first);
    expect(mergeLogs(first, [log('4', 4), log('3', 3)]).map((l) => l.id)).toEqual(['1', '2', '3', '4']);
    // A second run of the build numbers its lines from 1 again.
    expect(mergeLogs(first, [log('other', 2)]).map((l) => l.id)).toEqual(['1', '2', 'other']);
  });
});

describe('openSocket', () => {
  const session = { token: 'expired', refreshSession: vi.fn() };
  const http = createServer();
  let server: { close: () => Promise<void> };
  let openSocket: typeof import('../../../frontend/lib/socket').openSocket;

  beforeAll(async () => {
    await new Promise<void>((r) => http.listen(0, r));
    vi.stubEnv('NEXT_PUBLIC_SOCKET_URL', `http://localhost:${(http.address() as AddressInfo).port}`);
    vi.doMock('../../../frontend/lib/api-client', () => ({
      getAccessToken: () => session.token,
      refreshSession: session.refreshSession,
    }));
    vi.doMock('@api/lib/prisma', () => ({ prisma: {} }));
    vi.doMock('@api/lib/redis', () => ({ redis: {} }));
    vi.doMock('@api/deployments/deployment.service', () => ({ assertDeploymentOwnership: vi.fn() }));
    const { createSocketServer } = await import('@api/realtime/socket.server');
    server = createSocketServer(http);
    ({ openSocket } = await import('../../../frontend/lib/socket'));
  });
  afterAll(async () => {
    await server.close();
    vi.unstubAllEnvs();
  });

  it('refreshes an expired token and connects, instead of staying offline', async () => {
    const { signAccessToken } = await import('@api/auth/auth.tokens');
    session.refreshSession.mockImplementation(async () => {
      session.token = signAccessToken('u', 'u@example.com');
      return { ok: true, data: {} };
    });
    const { socket, close } = openSocket();
    await vi.waitFor(() => expect(socket.connected).toBe(true), 5000);
    expect(session.refreshSession).toHaveBeenCalledTimes(1);
    close();
  });

  it('stops trying when the session is gone', async () => {
    session.token = 'expired';
    session.refreshSession.mockClear().mockResolvedValue({ ok: false, status: 401, data: null });
    const { socket, close } = openSocket();
    await vi.waitFor(() => expect(session.refreshSession).toHaveBeenCalled(), 5000);
    await new Promise((r) => setTimeout(r, 200));
    expect(socket.connected).toBe(false);
    expect(session.refreshSession).toHaveBeenCalledTimes(1);
    close();
  });
});
