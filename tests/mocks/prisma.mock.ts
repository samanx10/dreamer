import { vi } from 'vitest';

/**
 * A hand-rolled mock of the subset of PrismaClient the api-server's service
 * layer actually calls. Deliberately NOT an auto-mock of the generated
 * client (that would mock hundreds of unused models/methods and hide which
 * calls a given service really makes) — every model/method here exists
 * because some test in this suite exercises it.
 *
 * `$transaction` defaults to just invoking the callback with this same mock
 * object as `tx` — every write this codebase does inside a transaction
 * (see deployment.service.ts's createDeploymentInternal) uses the same
 * `tx.model.method(...)` shape as the top-level client, so reusing the mock
 * itself as `tx` keeps `expect(prismaMock.deployment.create)` assertions
 * working whether the real call happened inside a transaction or not.
 */
export function createPrismaMock() {
  const mock = {
    project: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    deployment: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    deploymentStateTransition: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    deploymentEnvSnapshot: {
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    deploymentLog: {
      create: vi.fn(),
      createManyAndReturn: vi.fn(),
      findMany: vi.fn(),
    },
    projectMetricInterval: {
      findMany: vi.fn(),
    },
    webhookDelivery: {
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    apiToken: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: {
      create: vi.fn(),
    },
    customDomain: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    envVariable: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    userSession: {
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
    },
    notificationEvent: {
      create: vi.fn().mockResolvedValue({ id: 'event-1' }),
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    notificationChannel: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      delete: vi.fn(),
    },
    notificationDelivery: {
      create: vi.fn(),
      createManyAndReturn: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    notificationDeliveryAttempt: {
      create: vi.fn(),
    },
    notification: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: typeof mock) => unknown)(mock);
      }
      // Array-of-promises form isn't used by anything under test today, but
      // handling it keeps this mock honest about Prisma's real API shape.
      return Promise.all(arg as unknown[]);
    }),
  };

  return mock;
}

export type PrismaMock = ReturnType<typeof createPrismaMock>;
