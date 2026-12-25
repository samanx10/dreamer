import { describe, expect, it } from 'vitest';
import type { LogLine } from '../../../frontend/lib/dashboard-types';
import { diagnoseFailure } from '../../../frontend/lib/failure-diagnosis';
import { GENERIC_FAILURE, summarizeFailure } from '@api/notifications/failure-summary';

const BUILD = { errorCode: 'BUILD_FAILED', errorStep: 'build', errorMessage: 'Command "npm run build" exited with code 1' };

/** At least one line per rule in the frontend's RULES. */
const LINES = [
  'Build finished but expected output directory "dist" was not found at /x',
  'Root directory "apps/web" does not exist in the repository',
  'Invalid root directory "../up"',
  'fatal: Remote branch dev not found in upstream origin',
  'npm error Missing script: "build"',
  "npm error enoent ENOENT: no such file or directory, open '/app/package.json'",
  '`npm ci` can only install packages when your package.json and package-lock.json are in sync',
  'npm error code EBADENGINE',
  'npm error code ERESOLVE',
  'Error: Missing required environment variable: DATABASE_URL',
  'Invalid environment variables',
  'Error: STRIPE_KEY is not defined',
  'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
  'Treating warnings as errors because process.env.CI = true.',
  "Module not found: Error: Can't resolve './Button'",
  "Error: Cannot find module 'lodash'",
  'src/a.ts(1,1): error TS2304: Cannot find name',
  'sh: 1: vite: not found',
  'nothing in particular',
];

const log = (message: string): LogLine => ({ id: '1', sequence: 1, level: 'INFO', message, source: null, timestamp: '2026-12-25T00:00:00Z' });

describe('summarizeFailure', () => {
  it.each(LINES)('says what the deployment page says: %s', (message) => {
    const noisy = `noise\n${message}\nnoise`;
    expect(summarizeFailure(BUILD, [noisy])).toBe(diagnoseFailure(BUILD, [log(noisy)])!.title);
  });

  it.each([
    ['CLONE_FAILED', 'clone'],
    ['INSTALL_FAILED', 'install'],
    ['S3_UPLOAD_FAILED', 'upload'],
    ['CONTAINER_DEPLOY_FAILED', 'deploy'],
    ['IMAGE_BUILD_FAILED', 'build'],
    ['ENGINE_LAUNCH_FAILED', null],
    ['QUEUE_ENQUEUE_FAILED', null],
    ['BUILD_FAILED', 'install'],
    ['BUILD_FAILED', 'build'],
    [null, null],
  ])('falls back like the deployment page for %s at %s', (errorCode, errorStep) => {
    const failure = { errorCode, errorStep, errorMessage: null };
    expect(summarizeFailure(failure, [])).toBe(diagnoseFailure(failure, [])?.title ?? GENERIC_FAILURE);
  });

  it('never carries the raw error or the matching log line', () => {
    const summary = summarizeFailure({ ...BUILD, errorMessage: 'exited: TOKEN=abc123secret' }, ['TOKEN=abc123secret', 'npm error code ERESOLVE']);
    expect(summary).toBe('Two packages need versions of a dependency that conflict.');
  });

  it('blanks env values and URL credentials that a quoted name could contain', () => {
    const lines = ["Cannot find module 'sk_live_12345/lib'"];
    expect(summarizeFailure(BUILD, lines, ['12345', 'sk_live_12345'])).toBe('The package "[hidden]/lib" isn\'t installed.');
    expect(summarizeFailure(BUILD, ["Cannot find module 'https://bob:pw@npm.example/x'"])).not.toContain('pw');
  });

  it('blanks before cutting, so half a secret never survives the length limit', () => {
    const secret = 'S3CR3T'.repeat(5);
    const summary = summarizeFailure(BUILD, [`Cannot find module '${'x'.repeat(165)}${secret}'`], [secret]);
    expect(summary.length).toBeLessThanOrEqual(200);
    expect(summary).not.toContain('S3CR3T');
  });
});
