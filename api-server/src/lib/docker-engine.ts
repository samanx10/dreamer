import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import * as http from 'node:http';
import { env } from './env';

const execFileAsync = promisify(execFile);

/**
 * Thin wrapper around the `docker` CLI, reached via the host socket mounted
 * into api-server/build-worker (docker-compose.yml). Shells out with a real
 * argv array — never a shell string, so a project slug, branch name, or env
 * var value is never an injection surface — with no Docker SDK dependency.
 */

export interface DockerRunOptions {
  image: string;
  /** Container name — also how other containers on DOCKER_NETWORK reach this one by DNS. */
  name: string;
  envVars?: Record<string, string>;
  /** Extra bind mounts, each "host:container[:ro]". */
  volumes?: string[];
  /** Defaults to env.DOCKER_NETWORK. */
  network?: string;
  /** Resource limits passed straight to `docker run` (e.g. "512m", "0.5"). */
  memory?: string;
  cpus?: string;
}

/**
 * `docker run -d ...`. Returns the new container's ID. Used both for
 * build-engine (one-shot: it exits on its own when script.js's init()
 * finishes) and for long-running app containers (dynamic/SSR deploys) —
 * the only difference between the two call sites is which image/env/
 * volumes get passed in, not this function itself.
 */
export async function dockerRun(opts: DockerRunOptions): Promise<string> {
  const args = ['run', '-d', '--name', opts.name, '--network', opts.network ?? env.DOCKER_NETWORK];

  if (opts.memory) args.push('--memory', opts.memory);
  if (opts.cpus) args.push('--cpus', opts.cpus);

  for (const [key, value] of Object.entries(opts.envVars ?? {})) {
    args.push('-e', `${key}=${value}`);
  }

  for (const volume of opts.volumes ?? []) {
    args.push('-v', volume);
  }

  args.push(opts.image);

  const { stdout } = await execFileAsync('docker', args);
  return stdout.trim();
}

/**
 * `docker rm -f <nameOrId>`. Idempotent — a container that's already gone
 * (redeploy race, double-click Stop, manual cleanup) counts as success,
 * not an error.
 */
export async function dockerRemove(nameOrId: string): Promise<void> {
  if (!nameOrId) return;

  try {
    await execFileAsync('docker', ['rm', '-f', nameOrId]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/No such container/i.test(message)) {
      throw err;
    }
  }
}

/** `docker inspect --format {{.Id}} <name>` — null if the container doesn't exist. */
export async function dockerInspectId(name: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('docker', ['inspect', '--format', '{{.Id}}', name]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/** `docker rename <oldName> <newName>`. */
export async function dockerRename(oldName: string, newName: string): Promise<void> {
  await execFileAsync('docker', ['rename', oldName, newName]);
}

/**
 * Polls a URL with a plain HTTP GET until it responds at all (any status
 * code — this checks "is the process up and accepting connections", not
 * "does it return 200") or timeoutMs elapses. Used to confirm a
 * newly-started container is actually serving before tearing down whatever
 * it's replacing.
 */
export async function waitForHttpReady(
  url: string,
  timeoutMs = 30_000,
  intervalMs = 500
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const reachable = await new Promise<boolean>((resolve) => {
      const req = http.get(url, (res) => {
        res.destroy();
        resolve(true);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(2_000, () => {
        req.destroy();
        resolve(false);
      });
    });

    if (reachable) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(`Container at ${url} did not become reachable within ${timeoutMs}ms`);
}

/** `docker image inspect <ref>` — false if the image isn't present locally. */
export async function dockerImageExists(ref: string): Promise<boolean> {
  try {
    await execFileAsync('docker', ['image', 'inspect', '--format', '{{.Id}}', ref]);
    return true;
  } catch {
    return false;
  }
}

/**
 * `docker rmi <ref>` (untags it, and deletes the layers once nothing else
 * uses them). Idempotent — an image that's already gone counts as success.
 * Deliberately no `-f`: Docker refuses to remove an image a container still
 * runs from, which is exactly the guard retention wants.
 */
export async function dockerRemoveImage(ref: string): Promise<void> {
  if (!ref) return;

  try {
    await execFileAsync('docker', ['rmi', ref]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/No such image/i.test(message)) {
      throw err;
    }
  }
}

/** Every local tag of a repository, e.g. all `dreamer-app-my-project:*` images. */
export async function dockerListImageTags(repository: string): Promise<string[]> {
  const { stdout } = await execFileAsync('docker', [
    'images',
    '--filter',
    `reference=${repository}`,
    '--format',
    '{{.Repository}}:{{.Tag}}',
  ]);
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.endsWith(':<none>'));
}

export type LogStream = 'stdout' | 'stderr';

export interface ContainerLogsQuery {
  name: string;
  /** RFC 3339, inclusive, up to nanoseconds. */
  since: string;
  /** RFC 3339, inclusive. Leave out for "up to now". */
  until?: string;
  /** Reading stops after this many bytes. */
  maxBytes: number;
  timeoutMs: number;
}

/**
 * How a read ended. Unless it is 'complete', the lines passed on are only the
 * oldest part of the window.
 */
export type ContainerLogsResult = 'complete' | 'too_large' | 'timeout' | 'no_container';

/** `timestamp` always has nine decimals and ends in Z, so two of them compare as strings. */
export type OnLogLine = (stream: LogStream, timestamp: string, text: string) => void;

const LOG_LINE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z) ?([\s\S]*)$/;
/** One line is kept in memory up to here; the rest of it is dropped. */
const MAX_LOG_LINE_BYTES = 64 * 1024;

/** Splits a byte stream into lines without ever holding more than MAX_LOG_LINE_BYTES of one. */
function lineSplitter(onLine: (line: string) => void) {
  let parts: Buffer[] = [];
  let size = 0;
  const keep = (part: Buffer) => {
    const room = MAX_LOG_LINE_BYTES - size;
    if (room <= 0 || part.length === 0) return;
    parts.push(part.subarray(0, room));
    size += Math.min(part.length, room);
  };
  const flush = () => {
    if (size > 0) onLine(Buffer.concat(parts).toString('utf8'));
    parts = [];
    size = 0;
  };
  return {
    push(chunk: Buffer) {
      let start = 0;
      for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
        keep(chunk.subarray(start, end));
        flush();
        start = end + 1;
      }
      keep(chunk.subarray(start));
    },
    flush,
  };
}

/**
 * `docker logs --timestamps` for one window of time. Lines are handed over as
 * they arrive, oldest first within each stream, so a chatty container never
 * has to fit in memory. Works on a stopped container too.
 */
export function dockerLogs(query: ContainerLogsQuery, onLine: OnLogLine): Promise<ContainerLogsResult> {
  const args = ['logs', '--timestamps', '--since', query.since];
  if (query.until) args.push('--until', query.until);
  args.push(query.name);

  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let bytes = 0;
    let stopped: 'too_large' | 'timeout' | null = null;
    /** Lines without a timestamp come from the docker CLI, not from the app. */
    let cliMessage = '';

    const stop = (reason: 'too_large' | 'timeout') => {
      stopped ??= reason;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => stop('timeout'), query.timeoutMs);

    const read = (stream: LogStream) => {
      const lines = lineSplitter((line) => {
        const match = LOG_LINE.exec(line);
        if (match) onLine(stream, match[1]!, match[2]!);
        else if (stream === 'stderr') cliMessage = `${cliMessage}${line}\n`.slice(0, 2_000);
      });
      child[stream].on('data', (chunk: Buffer) => {
        if (stopped) return;
        bytes += chunk.length;
        lines.push(chunk);
        if (bytes > query.maxBytes) stop('too_large');
      });
      // A line cut off by stop() isn't passed on: it may miss its end.
      child[stream].on('end', () => {
        if (!stopped) lines.flush();
      });
    };
    read('stdout');
    read('stderr');

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (stopped) return resolve(stopped);
      if (code === 0) return resolve('complete');
      if (/No such container/i.test(cliMessage)) return resolve('no_container');
      reject(new Error(`docker logs exited with code ${code}: ${cliMessage.trim()}`));
    });
  });
}
