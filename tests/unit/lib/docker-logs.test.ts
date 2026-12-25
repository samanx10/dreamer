import '../../setup/test-env';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.fn();
vi.mock('node:child_process', async (original) => ({ ...(await original<object>()), spawn }));
const { dockerLogs } = await import('@api/lib/docker-engine');

class FakeChild extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn(() => this.finish(null));
  finish(code: number | null) {
    this.stdout.end();
    this.stderr.end();
    setTimeout(() => this.emit('close', code), 5);
  }
}

const AT = '2026-12-25T10:00:00.000000001Z';
const QUERY = { name: 'app', since: '2026-12-25T09:00:00Z', maxBytes: 100_000, timeoutMs: 1_000 };
let child: FakeChild;
const lines: string[][] = [];
const read = (query = {}) => dockerLogs({ ...QUERY, ...query }, (...line) => void lines.push(line));

beforeEach(() => {
  child = new FakeChild();
  lines.length = 0;
  spawn.mockReset().mockReturnValue(child);
});

describe('dockerLogs', () => {
  it('passes arguments as an array, without a shell', async () => {
    const done = read({ name: 'app; rm -rf /', until: AT });
    child.finish(0);
    expect(await done).toBe('complete');
    const [command, args, options] = spawn.mock.calls[0]!;
    expect([command, args]).toEqual(['docker', ['logs', '--timestamps', '--since', QUERY.since, '--until', AT, 'app; rm -rf /']]);
    expect(options.shell).toBeUndefined();
  });

  it('puts lines and characters split over chunks back together, on both streams', async () => {
    const done = read();
    const bytes = Buffer.from(`${AT} caf\u00e9\n${AT} \n${AT} last`);
    for (const byte of bytes) child.stdout.write(Buffer.from([byte]));
    child.stderr.write(`${AT} oops\n`);
    child.finish(0);
    await done;
    expect(lines.filter(([stream]) => stream === 'stdout')).toEqual([['stdout', AT, 'caf\u00e9'], ['stdout', AT, ''], ['stdout', AT, 'last']]);
    expect(lines).toContainEqual(['stderr', AT, 'oops']);
  });

  it('keeps only the start of an endless line', async () => {
    const done = read({ maxBytes: 1_000_000 });
    child.stdout.write(`${AT} ${'x'.repeat(300_000)}\n${AT} next\n`);
    child.finish(0);
    await done;
    expect(lines[0]![2]!.length).toBeLessThanOrEqual(64 * 1024);
    expect(lines[1]).toEqual(['stdout', AT, 'next']);
  });

  it('stops at the byte limit and at the deadline', async () => {
    const large = read({ maxBytes: 50 });
    child.stdout.write(`${AT} ${'x'.repeat(100)}\n`);
    expect(await large).toBe('too_large');
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');

    spawn.mockReturnValue((child = new FakeChild()));
    expect(await read({ timeoutMs: 20 })).toBe('timeout');
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('tells a missing container from any other failure', async () => {
    const missing = read();
    child.stderr.write('Error response from daemon: No such container: app\n');
    child.finish(1);
    expect(await missing).toBe('no_container');

    spawn.mockReturnValue((child = new FakeChild()));
    const failed = read();
    // The app printing the same words changes nothing.
    child.stderr.write(`${AT} No such container\nconfigured logging driver does not support reading\n`);
    child.finish(1);
    await expect(failed).rejects.toThrow('does not support reading');
    expect(lines).toEqual([['stderr', AT, 'No such container']]);
  });
});
