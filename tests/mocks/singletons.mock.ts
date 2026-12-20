import { vi } from 'vitest';

/** Mirrors the handful of ioredis commands lib/route-cache.ts, deployment.service.ts, etc. actually call. */
export function createRedisMock() {
  return {
    incr: vi.fn().mockResolvedValue(1),
    publish: vi.fn().mockResolvedValue(0),
    incrby: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    del: vi.fn().mockResolvedValue(1),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    eval: vi.fn().mockResolvedValue(1),
    call: vi.fn().mockResolvedValue('OK'),
  };
}
export type RedisMock = ReturnType<typeof createRedisMock>;

/** Mirrors the BullMQ Queue API surface deployment.service.ts calls (buildQueue.add / .getJob). */
export function createBuildQueueMock() {
  return {
    add: vi.fn().mockResolvedValue({ id: 'mock-job-id' }),
    getJob: vi.fn().mockResolvedValue(null),
    remove: vi.fn().mockResolvedValue(1),
  };
}
export type BuildQueueMock = ReturnType<typeof createBuildQueueMock>;
