import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));

const { DeploymentLogBuffer } = await import('@api/deployments/log-buffer');

let counters: Map<string, number>;
let nextId: bigint;

beforeEach(() => {
  vi.clearAllMocks();
  counters = new Map();
  nextId = 1n;
  redisMock.incrby.mockImplementation(async (key: string, n: number) => {
    const value = (counters.get(key) ?? 0) + n;
    counters.set(key, value);
    return value;
  });
  prismaMock.deploymentLog.createManyAndReturn.mockImplementation(async ({ data }: { data: Array<Record<string, unknown>> }) =>
    // Return in reverse to prove the buffer orders by sequence itself.
    data.map((d) => ({ ...d, id: nextId++, timestamp: new Date(), source: d.source ?? null })).reverse()
  );
});

function line(message: string) {
  return { level: 'INFO' as const, message };
}

describe('DeploymentLogBuffer', () => {
  it('batches lines into one INCRBY + one INSERT, and EXPIREs once per deployment', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    for (let i = 0; i < 5; i++) void buffer.push('dep', line(`l${i}`));
    await buffer.flush('dep');
    for (let i = 5; i < 8; i++) void buffer.push('dep', line(`l${i}`));
    await buffer.flush('dep');

    expect(redisMock.incrby).toHaveBeenNthCalledWith(1, 'deploy:seq:dep', 5);
    expect(redisMock.incrby).toHaveBeenNthCalledWith(2, 'deploy:seq:dep', 3);
    expect(redisMock.expire).toHaveBeenCalledTimes(1);
    expect(prismaMock.deploymentLog.createManyAndReturn).toHaveBeenCalledTimes(2);
    expect(redisMock.incr).not.toHaveBeenCalled();
  });

  it('assigns increasing sequences in arrival order and emits in that order', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    const emitted: Array<{ sequence: number; message: string }> = [];
    buffer.setEmitter((_id, logs) => emitted.push(...logs));

    const results = ['a', 'b', 'c'].map((m) => buffer.push('dep', line(m)));
    await buffer.flush('dep');
    void buffer.push('dep', line('d'));
    await buffer.flush('dep');

    expect(emitted.map((l) => [l.sequence, l.message])).toEqual([
      [1, 'a'],
      [2, 'b'],
      [3, 'c'],
      [4, 'd'],
    ]);
    await expect(results[1]).resolves.toMatchObject({ sequence: 2, message: 'b' });
  });

  it('flushes on its own when the batch is full', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 3);
    const all = ['1', '2', '3'].map((m) => buffer.push('dep', line(m)));
    await Promise.all(all);
    expect(prismaMock.deploymentLog.createManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it('flushes on its own after the interval', async () => {
    vi.useFakeTimers();
    try {
      const buffer = new DeploymentLogBuffer(100, 50);
      const pending = buffer.push('dep', line('x'));
      expect(prismaMock.deploymentLog.createManyAndReturn).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      await expect(pending).resolves.toMatchObject({ sequence: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps per-deployment order even when a slow write is still in flight', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    const emitted: string[] = [];
    buffer.setEmitter((_id, logs) => emitted.push(...logs.map((l) => l.message)));

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    prismaMock.deploymentLog.createManyAndReturn.mockImplementationOnce(async ({ data }: { data: Array<Record<string, unknown>> }) => {
      await gate;
      return data.map((d) => ({ ...d, id: nextId++, timestamp: new Date(), source: null }));
    });

    void buffer.push('dep', line('first'));
    const first = buffer.flush('dep');
    void buffer.push('dep', line('second'));
    const second = buffer.flush('dep');
    release();
    await Promise.all([first, second]);

    expect(emitted).toEqual(['first', 'second']);
  });

  it('flushAll writes every deployment (shutdown)', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    void buffer.push('a', line('x'));
    void buffer.push('b', line('y'));
    await buffer.flushAll();
    expect(prismaMock.deploymentLog.createManyAndReturn).toHaveBeenCalledTimes(2);
  });

  it('a failed write drops that batch without breaking later ones', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    prismaMock.deploymentLog.createManyAndReturn.mockRejectedValueOnce(new Error('db blip'));
    const lost = buffer.push('dep', line('lost'));
    await buffer.flush('dep');
    await expect(lost).rejects.toThrow('db blip');

    const kept = buffer.push('dep', line('kept'));
    await buffer.flush('dep');
    await expect(kept).resolves.toMatchObject({ sequence: 2, message: 'kept' });
    errorSpy.mockRestore();
  });
});
