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

  it("uses build-engine's own numbering, without touching Redis", async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    const stored = buffer.push('dep', { ...line('a'), lineId: 'run-7', seq: 7 });
    await buffer.flush('dep');
    await expect(stored).resolves.toMatchObject({ sequence: 7, message: 'a' });
    expect(redisMock.incrby).not.toHaveBeenCalled();
    expect(prismaMock.deploymentLog.createManyAndReturn).toHaveBeenCalledWith({
      data: [expect.objectContaining({ lineId: 'run-7', sequence: 7 })],
      skipDuplicates: true,
    });
    expect(prismaMock.deploymentLog.findMany).not.toHaveBeenCalled();
  });

  it('ignores an identity it could not store', async () => {
    const buffer = new DeploymentLogBuffer(10_000, 50);
    const bad = [
      { lineId: 'x'.repeat(65), seq: 1 },
      { lineId: 'ok', seq: 2 ** 31 },
      { lineId: 'ok', seq: 1.5 },
      { lineId: 'ok' },
      { seq: 4 },
    ];
    for (const identity of bad) void buffer.push('dep', { ...line('m'), ...identity });
    await buffer.flush('dep');
    const [{ data }] = prismaMock.deploymentLog.createManyAndReturn.mock.calls[0]!;
    expect(data.map((d: { lineId: unknown; sequence: number }) => [d.lineId, d.sequence])).toEqual([1, 2, 3, 4, 5].map((n) => [null, n]));
  });

  describe('two API processes receiving the same lines', () => {
    // A table with the unique index: a repeated (deploymentId, lineId) is skipped, NULLs never are.
    let table: Array<Record<string, any>>;
    beforeEach(() => {
      table = [];
      prismaMock.deploymentLog.createManyAndReturn.mockImplementation(async ({ data, skipDuplicates }: any) => {
        const inserted: typeof table = [];
        for (const d of data) {
          if (d.lineId && table.some((r) => r.deploymentId === d.deploymentId && r.lineId === d.lineId)) {
            if (!skipDuplicates) throw new Error('Unique constraint failed');
            continue;
          }
          const row = { ...d, id: nextId++, timestamp: new Date(), source: d.source ?? null };
          table.push(row);
          inserted.push(row);
        }
        return inserted;
      });
      prismaMock.deploymentLog.findMany.mockImplementation(async ({ where }: any) =>
        table.filter((r) => r.deploymentId === where.deploymentId && where.lineId.in.includes(r.lineId))
      );
    });

    function process() {
      const buffer = new DeploymentLogBuffer(10_000, 50);
      const seen: Array<{ id: string; sequence: number; message: string }> = [];
      buffer.setEmitter((_id, logs) => seen.push(...logs));
      return { buffer, seen };
    }

    it('stores each line once, and each viewer gets it once with the same id', async () => {
      const a = process();
      const b = process();
      const lines = Array.from({ length: 12 }, (_, i) => ({ ...line(`l${i + 1}`), lineId: `run-${i + 1}`, seq: i + 1 }));
      // Batches that don't line up, so inserts overlap partly.
      const send = async (p: ReturnType<typeof process>, from: number, to: number) => {
        for (const l of lines.slice(from, to)) void p.buffer.push('dep', l);
        await p.buffer.flush('dep');
      };
      await send(b, 0, 5);
      await send(a, 0, 10);
      await send(b, 5, 12);
      await send(a, 10, 12);

      const expected = lines.map((l) => l.message);
      expect(table).toHaveLength(12);
      expect([...table].sort((x, y) => x.sequence - y.sequence).map((r) => r.message)).toEqual(expected);
      expect(a.seen.map((l) => l.message)).toEqual(expected);
      expect(b.seen).toEqual(a.seen);
    });

    it('still stores lines from an old build image, which carry no id', async () => {
      const a = process();
      void a.buffer.push('dep', line('same'));
      void a.buffer.push('dep', line('same'));
      await a.buffer.flush('dep');
      expect(table.map((r) => [r.lineId, r.sequence])).toEqual([[null, 1], [null, 2]]);
      expect(a.seen).toHaveLength(2);
    });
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
