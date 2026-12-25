import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { recordMountPaths } from './api-reference/route-inventory';

/**
 * npm run api-reference         writes frontend/content/docs/api/reference.md
 * npm run api-reference:check   fails if that file doesn't match the routes
 *
 * Only reads the route table. The values below replace anything from .env
 * (dotenv never overrides), so this can't reach a real database or Redis.
 */
const PLACEHOLDER_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  FRONTEND_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unused',
  REDIS_URL: 'redis://127.0.0.1:1',
  REDIS_BUILDER_URL: 'redis://127.0.0.1:1',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  JWT_REFRESH_SECRET: 'x'.repeat(32),
  ENCRYPTION_KEY: '0'.repeat(64),
  AWS_ACCESS_KEY_ID: 'unused',
  AWS_SECRET_ACCESS_KEY: 'unused',
  S3_ENDPOINT_URL: 'http://127.0.0.1:1',
  BASE_DOMAIN: 'example.com',
  DOCKER_BUILD_ENGINE_IMAGE: 'unused',
};
Object.assign(process.env, PLACEHOLDER_ENV);
// The Redis clients complain that nothing listens on port 1. Expected here.
console.error = () => undefined;
process.on('unhandledRejection', () => undefined);

const OUTPUT = fileURLToPath(new URL('../../frontend/content/docs/api/reference.md', import.meta.url));

function finish(code: number, message: string): never {
  process.stdout.write(`${message}\n`);
  process.exit(code);
}

try {
  recordMountPaths();
  const [{ app }, { renderApiReference }] = await Promise.all([import('../src/app'), import('./api-reference/render')]);
  const markdown = renderApiReference(app);

  if (!process.argv.includes('--check')) {
    writeFileSync(OUTPUT, markdown);
    finish(0, `Wrote ${OUTPUT}`);
  }
  const current = readFileSync(OUTPUT, 'utf8').replace(/\r\n/g, '\n');
  if (current !== markdown) finish(1, 'The API reference is out of date. Run: npm run api-reference');
  finish(0, 'The API reference matches the routes.');
} catch (err) {
  finish(1, err instanceof Error ? err.message : String(err));
}
