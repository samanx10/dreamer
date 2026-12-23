import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Stream consumer: acks, retries, heartbeats, and per-deployment ordering with
// cross-deployment concurrency (#4).

const transitionDeploymentStatus = vi.fn();
const handleImageReady = vi.fn();
const recordCommitInfo = vi.fn();
const appendLogLine = vi.fn();

vi.mock('@api/deployments/deployment.service', async () => {
  const state = await import('@api/deployments/deployment-state');
  return {
    transitionDeploymentStatus,
    handleImageReady,
    recordCommitInfo,
    appendLogLine,
    isInvalidTransitionError: state.isInvalidTransitionError,
  };
});
vi.mock('@api/deployments/log-buffer', () => ({ deploymentLogBuffer: { setEmitter: vi.fn() } }));
vi.mock('@api/lib/prisma', () => ({ prisma: {} }));
vi.mock('@api/lib/redis', () => ({ redis: {}, createResilientRedisClient: vi.fn() }));
vi.mock('@api/realtime/socket.server', () => ({ roomFor: (id: string) => `deployment:${id}` }));

const { __testing } = await import('@api/realtime/log-relay');
const { KeyedSerialQueue } = await import('@api/realtime/keyed-queue');

const ackClient = { xack: vi.fn().mockResolvedValue(1), xclaim: vi.fn().mockResolvedValue([]) };
const emit = vi.fn();
const io = { to: vi.fn(() => ({ emit })) };

function entry(deploymentId: string, payload: object): string[] {
  return ['deploymentId', deploymentId, 'payload', JSON.stringify(payload)];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('stream entry handling', () => {
  it('acks after a successful transition and pushes the status', async () => {
    transitionDeploymentStatus.mockResolvedValue({ status: 'BUILDING', url: null });
    await __testing.handleStreamEntry(ackClient as never, io as never, '1-0', entry('dep', { type: 'status', status: 'BUILDING' }));
    expect(ackClient.xack).toHaveBeenCalledWith('deployment-events-stream', expect.any(String), '1-0');
    expect(emit).toHaveBeenCalledWith('status', { status: 'BUILDING', url: null });
  });

  it('acks a lost claim (null) without emitting — e.g. a late event after a stop', async () => {
    transitionDeploymentStatus.mockResolvedValue(null);
    await __testing.handleStreamEntry(ackClient as never, io as never, '2-0', entry('dep', { type: 'status', status: 'RUNNING' }));
    expect(ackClient.xack).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('leaves any other failure unacked for the reclaim sweep', async () => {
    transitionDeploymentStatus.mockRejectedValue(new Error('connection reset'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await __testing.handleStreamEntry(ackClient as never, io as never, '5-0', entry('dep', { type: 'status', status: 'BUILDING' }));
    expect(ackClient.xack).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('heartbeats a long entry so it is not reclaimed while still running', async () => {
    vi.useFakeTimers();
    try {
      let finish!: () => void;
      handleImageReady.mockImplementation(() => new Promise((r) => (finish = () => r(null))));
      const done = __testing.handleStreamEntry(
        ackClient as never,
        io as never,
        '6-0',
        entry('dep', { type: 'image_ready', imageUri: 'x', url: 'y' })
      );
      await vi.advanceTimersByTimeAsync(11_000);
      expect(ackClient.xclaim).toHaveBeenCalledWith('deployment-events-stream', expect.any(String), expect.any(String), 0, '6-0', 'JUSTID');
      finish();
      await done;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('KeyedSerialQueue', () => {
  it('runs one key in order but lets other keys overtake a slow task', async () => {
    const queue = new KeyedSerialQueue(8);
    const order: string[] = [];
    let releaseSlow!: () => void;
    const slow = new Promise<void>((r) => (releaseSlow = r));

    const a1 = queue.run('A', async () => {
      await slow; // e.g. image_ready waiting on a container health check
      order.push('A1');
    });
    const a2 = queue.run('A', async () => order.push('A2'));
    const b1 = queue.run('B', async () => order.push('B1'));

    await b1;
    expect(order).toEqual(['B1']); // B was not blocked behind A1

    releaseSlow();
    await Promise.all([a1, a2]);
    expect(order).toEqual(['B1', 'A1', 'A2']); // A stayed in order
  });

  it('a failed task does not block the next one for the same key', async () => {
    const queue = new KeyedSerialQueue();
    const failed = queue.run('A', async () => {
      throw new Error('boom');
    });
    await expect(failed).rejects.toThrow('boom');
    await expect(queue.run('A', async () => 'next')).resolves.toBe('next');
  });

  it('caps total concurrency', async () => {
    const queue = new KeyedSerialQueue(2);
    let active = 0;
    let peak = 0;
    await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((key) =>
        queue.run(key, async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, 5));
          active--;
        })
      )
    );
    expect(peak).toBe(2);
  });
});
