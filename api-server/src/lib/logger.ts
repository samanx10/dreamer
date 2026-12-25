import { AsyncLocalStorage } from 'node:async_hooks';

interface LogContext {
  /** requestId for HTTP requests, deploymentId for build-worker jobs — see runWithContext callers. */
  correlationId: string;
  /** e.g. 'http' | 'build-worker' | 'log-relay' — which part of the system this log came from. */
  source: string;
  /** Set when the request was made with an API token, so logs and audit rows can say which one. */
  apiTokenId?: string;
}

const storage = new AsyncLocalStorage<LogContext>();

/**
 * Wraps a function so every log call made anywhere inside it (including in
 * awaited service functions several layers deep) automatically carries
 * `correlationId`, without passing req/job through every signature.
 * request-context.middleware.ts calls this once per HTTP request;
 * build.worker.ts calls it once per job.
 */
export function runWithContext<T>(context: LogContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}

export function setContextApiToken(apiTokenId: string): void {
  const ctx = storage.getStore();
  if (ctx) ctx.apiTokenId = apiTokenId;
}

export function getContextApiToken(): string | undefined {
  return storage.getStore()?.apiTokenId;
}

type Level = 'info' | 'warn' | 'error';

function emit(level: Level, message: string, meta?: Record<string, unknown>) {
  const ctx = storage.getStore();
  const line = {
    level,
    time: new Date().toISOString(),
    message,
    correlationId: ctx?.correlationId,
    source: ctx?.source,
    apiTokenId: ctx?.apiTokenId,
    ...meta,
  };
  // One JSON line per log — trivially greppable by correlationId and
  // directly ingestible by any log aggregator later without changing a
  // single call site.
  const line_str = JSON.stringify(line, (_key, value) => (value instanceof Error ? serializeError(value) : value));
  if (level === 'error') console.error(line_str);
  else if (level === 'warn') console.warn(line_str);
  else console.log(line_str);
}

function serializeError(err: Error) {
  return { name: err.name, message: err.message, stack: err.stack };
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
};
