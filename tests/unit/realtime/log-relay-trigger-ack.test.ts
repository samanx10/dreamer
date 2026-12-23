import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Stream consumer (#4): a trigger rejection (P0001) can never succeed on a
// retry, so it is acked; any other failure stays pending for the reclaim sweep.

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
vi.mock('@api/lib/prisma', () => ({ prisma: {} }));
vi.mock('@api/lib/redis', () => ({ redis: {}, createResilientRedisClient: vi.fn() }));
vi.mock('@api/realtime/socket.server', () => ({ roomFor: (id: string) => `deployment:${id}` }));

const { __testing } = await import('@api/realtime/log-relay');

const streamClient = { xack: vi.fn().mockResolvedValue(1) };
const emit = vi.fn();
const io = { to: vi.fn(() => ({ emit })) };

function entry(deploymentId: string, payload: object): string[] {
  return ['deploymentId', deploymentId, 'payload', JSON.stringify(payload)];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('stream entry handling: trigger rejections', () => {
  it('acks a lost claim (null) without emitting — e.g. a late event after a stop', async () => {
    transitionDeploymentStatus.mockResolvedValue(null);
    await __testing.handleStreamEntry(streamClient as never, io as never, '2-0', entry('dep', { type: 'status', status: 'RUNNING' }));
    expect(streamClient.xack).toHaveBeenCalledWith('deployment-events-stream', expect.any(String), '2-0');
    expect(emit).not.toHaveBeenCalled();
  });

  it('acks a trigger rejection (P0001) instead of retrying it forever', async () => {
    const err = Object.assign(new Error('Invalid deployment status transition from STOPPED to RUNNING'), { code: 'P0001' });
    transitionDeploymentStatus.mockRejectedValue(err);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await __testing.handleStreamEntry(streamClient as never, io as never, '3-0', entry('dep', { type: 'status', status: 'RUNNING' }));
    expect(streamClient.xack).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('also recognises the trigger message when it is wrapped as a cause', async () => {
    const err = new Error('Transaction failed', { cause: { message: 'ERROR: Invalid deployment status transition from FAILED to STARTING' } });
    handleImageReady.mockRejectedValue(err);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await __testing.handleStreamEntry(streamClient as never, io as never, '4-0', entry('dep', { type: 'image_ready', imageUri: 'x', url: 'y' }));
    expect(streamClient.xack).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaves any other failure unacked for the reclaim sweep', async () => {
    transitionDeploymentStatus.mockRejectedValue(new Error('connection reset'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await __testing.handleStreamEntry(streamClient as never, io as never, '5-0', entry('dep', { type: 'status', status: 'BUILDING' }));
    expect(streamClient.xack).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
