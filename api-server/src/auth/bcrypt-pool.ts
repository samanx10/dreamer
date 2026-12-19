import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import os from 'node:os';
import bcrypt from 'bcryptjs';
import { logger } from '../lib/logger';

/**
 * bcrypt off the event loop.
 *
 * bcryptjs is pure JS. Its async API yields between rounds, so it doesn't
 * freeze the loop outright, but every cost-12 hash/compare still burns
 * ~250ms of CPU on the ONE thread that also serves every other request. A
 * burst of logins therefore queues everything behind it.
 *
 * This is a small, dependency-free worker_threads pool running bcryptjs's
 * synchronous functions. Same library, same cost factor, same `$2a/$2b`
 * hashes — only the thread changes. Native `bcrypt` was not used: the API
 * image is `node:22-alpine` (musl), where a native addon needs musl
 * prebuilds or a compiler toolchain in the image, for no gain over this.
 *
 * Size: BCRYPT_POOL_SIZE (default: available cores - 1, clamped to 1..4).
 * BCRYPT_POOL_SIZE=0 disables the pool and uses bcryptjs's async API on
 * the main thread (the previous behaviour). If a worker can't be started
 * at all, calls fall back to the same main-thread path.
 */

// The worker body is plain CommonJS evaluated from a string, so it runs the
// same under `tsx`, `tsc` output and vitest — no separate .js file to ship
// or resolve. bcryptjs is loaded by absolute path (resolved from THIS
// module), so it's the exact same copy the main thread uses.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const bcrypt = require(workerData.bcryptPath);
parentPort.on('message', (msg) => {
  try {
    const result = msg.op === 'hash'
      ? bcrypt.hashSync(msg.a, msg.b)
      : bcrypt.compareSync(msg.a, msg.b);
    parentPort.postMessage({ id: msg.id, result });
  } catch (err) {
    parentPort.postMessage({ id: msg.id, error: err && err.message ? err.message : String(err) });
  }
});
`;

type Op = 'hash' | 'compare';

interface Task {
  id: number;
  op: Op;
  a: string;
  b: string | number;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface PoolWorker {
  worker: Worker;
  current: Task | null;
}

function resolvePoolSize(): number {
  const raw = process.env.BCRYPT_POOL_SIZE;
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 0) return n;
  }
  const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  return Math.max(1, Math.min(4, cores - 1));
}

let bcryptPath: string | null = null;
function getBcryptPath(): string {
  if (!bcryptPath) bcryptPath = createRequire(import.meta.url).resolve('bcryptjs');
  return bcryptPath;
}

const workers: PoolWorker[] = [];
const queue: Task[] = [];
let nextId = 1;
let poolBroken = false;

function spawnWorker(): PoolWorker | null {
  try {
    const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { bcryptPath: getBcryptPath() } });
    // Never keep the process alive just because the pool exists.
    worker.unref();
    const entry: PoolWorker = { worker, current: null };

    worker.on('message', (msg: { id: number; result?: unknown; error?: string }) => {
      const task = entry.current;
      entry.current = null;
      if (task && task.id === msg.id) {
        if (msg.error !== undefined) task.reject(new Error(msg.error));
        else task.resolve(msg.result);
      }
      drain();
    });

    const onDeath = (err?: Error) => {
      const idx = workers.indexOf(entry);
      if (idx !== -1) workers.splice(idx, 1);
      if (entry.current) {
        entry.current.reject(err ?? new Error('bcrypt worker exited unexpectedly'));
        entry.current = null;
      }
      // A replacement is spawned lazily by the next drain().
      drain();
    };
    worker.on('error', (err: unknown) => {
      logger.error('bcrypt worker crashed', { err });
      onDeath(err instanceof Error ? err : new Error(String(err)));
    });
    worker.on('exit', (code) => {
      if (workers.includes(entry)) onDeath(new Error(`bcrypt worker exited with code ${code}`));
    });

    workers.push(entry);
    return entry;
  } catch (err) {
    logger.error('Could not start a bcrypt worker thread; hashing on the main thread instead', { err });
    poolBroken = true;
    return null;
  }
}

function drain(): void {
  while (queue.length > 0) {
    let idle = workers.find((w) => w.current === null);
    if (!idle && workers.length < resolvePoolSize() && !poolBroken) {
      idle = spawnWorker() ?? undefined;
    }
    if (!idle) {
      if (poolBroken && workers.length === 0) {
        // Nothing will ever pick these up — run them on the main thread.
        for (const task of queue.splice(0)) runOnMainThread(task);
      }
      return;
    }
    const task = queue.shift()!;
    idle.current = task;
    idle.worker.postMessage({ id: task.id, op: task.op, a: task.a, b: task.b });
  }
}

function runOnMainThread(task: Pick<Task, 'op' | 'a' | 'b' | 'resolve' | 'reject'>): void {
  const work = task.op === 'hash' ? bcrypt.hash(task.a, task.b as number) : bcrypt.compare(task.a, task.b as string);
  work.then(task.resolve, task.reject);
}

function submit<T>(op: Op, a: string, b: string | number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const task: Task = { id: nextId++, op, a, b, resolve: resolve as (v: unknown) => void, reject };
    if (resolvePoolSize() === 0 || poolBroken) {
      runOnMainThread(task);
      return;
    }
    queue.push(task);
    drain();
  });
}

/** bcrypt hash with the given cost, computed on a worker thread. */
export function bcryptHash(value: string, rounds: number): Promise<string> {
  return submit<string>('hash', value, rounds);
}

/** bcrypt compare (`$2a$`/`$2b$`/`$2y$` hashes), computed on a worker thread. */
export function bcryptCompare(value: string, hash: string): Promise<boolean> {
  return submit<boolean>('compare', value, hash);
}

/** Terminates every pool thread. For tests and graceful shutdown; the pool respawns on next use. */
export async function closeBcryptPool(): Promise<void> {
  const all = workers.splice(0);
  await Promise.all(all.map((w) => w.worker.terminate()));
}

/** Visible for tests: how many worker threads currently exist. */
export function bcryptPoolStats(): { workers: number; queued: number; busy: number } {
  return { workers: workers.length, queued: queue.length, busy: workers.filter((w) => w.current).length };
}
