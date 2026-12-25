import { z } from 'zod';

export const RUNTIME_LOG_RANGES = { '15m': 15, '1h': 60, '6h': 6 * 60, '24h': 24 * 60, '7d': 7 * 24 * 60 } as const;
export type RuntimeLogRange = keyof typeof RUNTIME_LOG_RANGES;

// `since` is the start of the range the first page was asked for. `before` is a
// line id (runtime-logs.service.ts): the next page holds lines older than it.
const cursorShape = z.object({
  since: z.number().int().min(0).max(8.64e15),
  before: z
    .string()
    .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z[oe]\d{1,9}$/)
    .refine((id) => !Number.isNaN(Date.parse(id.slice(0, 30)))),
});
export type RuntimeLogCursor = z.infer<typeof cursorShape>;

export function encodeCursor(cursor: RuntimeLogCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeCursor(value: string): unknown {
  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

const cursorSchema = z
  .string()
  .max(512)
  .transform((value, ctx): RuntimeLogCursor => {
    const parsed = cursorShape.safeParse(decodeCursor(value));
    if (parsed.success) return parsed.data;
    ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
    return z.NEVER;
  });

export const runtimeLogsQuerySchema = z.object({
  params: z.object({ projectId: z.uuid() }),
  query: z
    .object({
      range: z.enum(Object.keys(RUNTIME_LOG_RANGES) as [RuntimeLogRange, ...RuntimeLogRange[]]).default('1h'),
      q: z.string().trim().max(200).optional(),
      /** Next page, going back in time. */
      cursor: cursorSchema.optional(),
      /** Poll: only lines from this time (epoch ms) on. */
      after: z.coerce.number().int().positive().optional(),
    })
    .refine((query) => !(query.cursor && query.after), { message: 'Use either cursor or after' }),
});
export type RuntimeLogsQuery = z.infer<typeof runtimeLogsQuerySchema>['query'];

export interface RuntimeLogLine {
  /** Unique within the container's output, and the same on every read. */
  id: string;
  timestamp: string;
  message: string;
  level: 'ERROR' | 'WARN' | 'INFO';
  /** Always the app: a container's output has no lines from the platform. */
  source: 'app';
  /** Set when the message was cut at the length limit. */
  truncated: boolean;
}

export type RuntimeLogsState =
  /** `lines` answers the query (and may be empty). */
  | 'ok'
  /** The live deployment is static files: nothing of it runs on a server. */
  | 'static'
  | 'not_deployed'
  /** The app's container doesn't exist, so its output is gone. */
  | 'not_running';

export interface RuntimeLogsPage {
  state: RuntimeLogsState;
  /** Oldest first. */
  lines: RuntimeLogLine[];
  /** Pass as `cursor` for older lines; null at the start of the range. */
  olderCursor: string | null;
}
