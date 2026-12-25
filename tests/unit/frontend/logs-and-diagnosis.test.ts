import { describe, expect, it } from 'vitest';
import type { LogLine } from '../../../frontend/lib/dashboard-types';
import { diagnoseFailure } from '../../../frontend/lib/failure-diagnosis';
import { mergeLogs } from '../../../frontend/lib/log-lines';
import { groupLogSteps } from '../../../frontend/lib/log-steps';

let n = 0;
const line = (message: string, level: LogLine['level'] = 'INFO', second = n): LogLine => ({
  id: String(++n),
  sequence: n,
  level,
  message,
  source: null,
  timestamp: new Date(Date.UTC(2026, 11, 25, 0, 0, second)).toISOString(),
});
const failure = (errorMessage: string | null, errorCode = 'BUILD_FAILED', errorStep = 'build') => ({ errorMessage, errorCode, errorStep });

describe('groupLogSteps', () => {
  it('splits on SYSTEM markers, with durations and the failing step marked', () => {
    const steps = groupLogSteps([
      line('Build started', 'SYSTEM', 0),
      line('Cloning https://github.com/a/b (branch: main)', 'SYSTEM', 1),
      line('Installing dependencies: npm ci', 'SYSTEM', 4),
      line('added 12 packages', 'INFO', 9),
      line('Building: npm run build', 'SYSTEM', 10),
      line('Fatal error: nope', 'ERROR', 12),
    ]);
    expect(steps.map((s) => [s.id, s.lines.length, s.durationMs, s.hasError])).toEqual([
      ['clone', 2, 4000, false],
      ['install', 2, 6000, false],
      ['build', 2, 2000, true],
    ]);
  });

  it("ignores markers in the user's own output and never reopens a step on a repeated marker", () => {
    const steps = groupLogSteps([
      line('Building: npm run build', 'SYSTEM'),
      line('Starting upload to storage', 'INFO'),
      line('Installing dependencies: npm ci', 'SYSTEM'),
      line('Building: npm run build', 'SYSTEM'),
    ]);
    expect(steps.map((s) => s.id)).toEqual(['build']);
  });

  it('keeps lines that arrive before any marker, and handles an empty log', () => {
    expect(groupLogSteps([line('early')])[0].lines).toHaveLength(1);
    expect(groupLogSteps([])).toEqual([]);
  });
});

describe('mergeLogs', () => {
  const at = (sequence: number, message = `line ${sequence}`): LogLine => ({ ...line(message), sequence });
  const order = (logs: LogLine[]) => logs.map((l) => l.sequence);

  it('appends, fills gaps in order and skips repeats', () => {
    const logs = mergeLogs([], [at(1), at(2)]);
    expect(order(mergeLogs(logs, [at(3), at(4)]))).toEqual([1, 2, 3, 4]);
    expect(order(mergeLogs(mergeLogs(logs, [at(6)]), [at(2), at(3), at(4), at(4), at(5), at(6)]))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(mergeLogs(logs, [at(2)])).toBe(logs);
    expect(mergeLogs(logs, [])).toBe(logs);
  });

  it('strips terminal colour codes', () => {
    expect(mergeLogs([], [at(1, '\u001b[36mINFO\u001b[0m[0001] Building')])[0].message).toBe('INFO[0001] Building');
  });
});

describe('diagnoseFailure', () => {
  it.each([
    ['Build finished but expected output directory "dist" was not found at /x', '"dist" folder', 'settings'],
    ['Root directory "apps/web" does not exist in the repository', '"apps/web"', 'settings'],
    ['fatal: Remote branch dev not found in upstream origin', '"dev"', 'settings'],
    ['npm error Missing script: "build"', '"build" script', 'settings'],
    ['Error: Missing required environment variable: DATABASE_URL', 'DATABASE_URL', 'env'],
    ['Error: STRIPE_KEY is not defined', 'STRIPE_KEY', 'env'],
    ['npm error code EBADENGINE', 'Node.js version', undefined],
    ['npm error notsup Required: {"node":">=24"}', 'Node.js >=24', undefined],
    ['error foo@1.0.0: The engine "node" is incompatible with this module. Expected version ">=24". Got "22.1.0"', 'Node.js >=24', undefined],
    ['sh: 1: vite: not found', '"vite"', 'settings'],
    ["Module not found: Error: Can't resolve './Button'", 'file "./Button"', undefined],
    ["Error: Cannot find module 'lodash'", 'package "lodash"', undefined],
    ["Module not found: Can't resolve 'lodash/debounce'", 'package "lodash"', undefined],
    ["Module not found: Can't resolve '@acme/ui/button'", 'package "@acme/ui"', undefined],
    ['npm error code ERESOLVE', 'conflict', 'settings'],
  ])('%s', (message, title, section) => {
    const result = diagnoseFailure(failure('Command "npm run build" exited with code 1'), [line(`noise\n${message}\nnoise`)]);
    expect(result?.title).toContain(title);
    expect(result?.action?.section.split('#')[0]).toBe(section);
    expect(result?.evidence).toBe(message);
  });

  it('does not blame an engine warning from a build that failed for another reason', () => {
    const logs = [line('npm warn EBADENGINE Unsupported engine {', 'WARN'), line('src/a.ts(1,1): error TS2304: Cannot find name')];
    expect(diagnoseFailure(failure('exited with code 2'), logs)?.title).toContain('TypeScript');
  });

  it('falls back to the error code, then the step, then nothing', () => {
    expect(diagnoseFailure(failure('AccessDenied', 'S3_UPLOAD_FAILED', 'upload'), [])?.title).toContain('uploaded');
    expect(diagnoseFailure(failure('exited with code 1'), [])?.title).toBe('The build command failed.');
    expect(diagnoseFailure({ errorCode: null, errorStep: null, errorMessage: null }, [])).toBeNull();
  });
});
