import '../../setup/test-env';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createPrismaMock, type PrismaMock } from '../../mocks/prisma.mock';
import { createRedisMock } from '../../mocks/singletons.mock';

const prismaMock: PrismaMock = createPrismaMock();
const redisMock = createRedisMock();
vi.mock('@api/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('@api/lib/redis', () => ({ redis: redisMock }));

const { subdomainRouteCacheKey, invalidateRouteCache } = await import('@api/lib/route-cache');
const { env } = await import('@api/lib/env');

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.customDomain.findMany.mockResolvedValue([]);
});

describe('subdomainRouteCacheKey', () => {
  it('is route:{full hostname}, the key both proxies cache under', () => {
    expect(subdomainRouteCacheKey('myapp', 'singularitydev.xyz')).toBe('route:myapp.singularitydev.xyz');
    // Local dev: Host "med.localhost:9000" -> proxies strip the port.
    expect(subdomainRouteCacheKey('med', 'localhost')).toBe('route:med.localhost');
  });

  it('lowercases (browsers send a lowercase Host)', () => {
    expect(subdomainRouteCacheKey('MyApp', 'SingularityDev.xyz')).toBe('route:myapp.singularitydev.xyz');
  });

  it('defaults to env.BASE_DOMAIN', () => {
    expect(subdomainRouteCacheKey('myapp')).toBe(`route:myapp.${env.BASE_DOMAIN}`);
  });
});

describe('invalidateRouteCache', () => {
  it('deletes the subdomain key, the legacy slug key and every verified custom domain', async () => {
    prismaMock.customDomain.findMany.mockResolvedValue([{ domain: 'polyglot.com' }]);

    await invalidateRouteCache('myapp', 'project-1');

    expect(redisMock.del).toHaveBeenCalledWith(
      `route:myapp.${env.BASE_DOMAIN}`,
      'route:myapp',
      'route:polyglot.com'
    );
  });

  it('publishes the hosts on route-invalidate so proxies drop their in-process L1', async () => {
    prismaMock.customDomain.findMany.mockResolvedValue([{ domain: 'Polyglot.com' }]);

    await invalidateRouteCache('myapp', 'project-1');

    expect(redisMock.publish).toHaveBeenCalledWith(
      'route-invalidate',
      JSON.stringify({ hosts: [`myapp.${env.BASE_DOMAIN}`, 'polyglot.com'] })
    );
    // After the L2 delete, so a proxy can't re-read the old route from Redis.
    expect(redisMock.del.mock.invocationCallOrder[0]!).toBeLessThan(redisMock.publish.mock.invocationCallOrder[0]!);
  });

  it('never throws on a Redis error', async () => {
    redisMock.del.mockRejectedValueOnce(new Error('down'));
    redisMock.publish.mockRejectedValueOnce(new Error('down'));
    await expect(invalidateRouteCache('myapp', 'project-1')).resolves.toBeUndefined();
  });
});
