/**
 * Runs tasks one at a time per key and concurrently across keys, with a cap
 * on how many run at once overall.
 *
 * log-relay uses it with key = deploymentId: one deployment's stream events
 * are still applied strictly in stream order (BUILDING before STARTING
 * before RUNNING), but a long `image_ready` (a container boot + health check
 * can take up to 30s) no longer holds up every other deployment's events behind it.
 */
export class KeyedSerialQueue {
  private readonly tails = new Map<string, Promise<void>>();
  private running = 0;
  private readonly slotWaiters: Array<() => void> = [];

  constructor(private readonly maxConcurrent = 32) {}

  /** Number of keys with queued or running work. */
  get activeKeys(): number {
    return this.tails.size;
  }

  /**
   * Queues `task` behind earlier tasks with the same key. The returned
   * promise settles when the task does; a failed task never blocks the
   * tasks queued after it.
   */
  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.then(async () => {
      await this.acquireSlot();
      try {
        return await task();
      } finally {
        this.releaseSlot();
      }
    });
    const tail = result.then(
      () => undefined,
      () => undefined
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }

  /** Resolves once every task queued so far has settled. */
  async drain(): Promise<void> {
    while (this.tails.size > 0) {
      await Promise.all([...this.tails.values()]);
    }
  }

  private acquireSlot(): Promise<void> {
    if (this.running < this.maxConcurrent) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.slotWaiters.push(() => {
        this.running++;
        resolve();
      });
    });
  }

  private releaseSlot(): void {
    this.running--;
    const next = this.slotWaiters.shift();
    if (next) next();
  }
}
