import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { recordMountPaths } from '../../../api-server/scripts/api-reference/route-inventory';
import { createPrismaMock } from '../../mocks/prisma.mock';
import { createBuildQueueMock, createRedisMock } from '../../mocks/singletons.mock';

vi.mock('@api/lib/prisma', () => ({ prisma: createPrismaMock() }));
vi.mock('@api/lib/redis', () => ({ redis: createRedisMock(), createResilientRedisClient: createRedisMock }));
vi.mock('@api/lib/queue', () => ({ buildQueue: createBuildQueueMock(), createQueueConnection: createRedisMock }));

const PAGE = fileURLToPath(new URL('../../../frontend/content/docs/api/reference.md', import.meta.url));

async function load() {
  recordMountPaths();
  const { app } = await import('@api/app');
  const { renderApiReference } = await import('../../../api-server/scripts/api-reference/render');
  return { app, renderApiReference };
}

describe('API reference', () => {
  it('matches the registered routes (npm run api-reference in api-server)', async () => {
    const { app, renderApiReference } = await load();
    expect(readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n')).toBe(renderApiReference(app));
  });

  it('fails when a route is missing from the catalog', async () => {
    const { app, renderApiReference } = await load();
    app.get('/api/brand-new', (_req, res) => void res.end());
    expect(() => renderApiReference(app)).toThrow('GET /api/brand-new is not documented');
  });
});
