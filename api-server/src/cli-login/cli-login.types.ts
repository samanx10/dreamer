import { z } from 'zod';
import { tokenGrantSchema } from '../api-tokens/api-token.types';

/** No vowels (no accidental words) and nothing that looks like something else: no 0/O, 1/I/L, U/V, 2/Z, 5/S, 8/B. */
export const USER_CODE_ALPHABET = 'CDFGHJKMNPQRTWXY34679';
export const USER_CODE_LENGTH = 8;
export const CLI_LOGIN_TTL_SECONDS = 10 * 60;
export const CLI_LOGIN_POLL_SECONDS = 3;

/** Accepts what people type: lower case, with or without the dash or spaces. */
const userCodeSchema = z
  .string()
  .max(32)
  .transform((value) => value.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(z.string().regex(new RegExp(`^[${USER_CODE_ALPHABET}]{${USER_CODE_LENGTH}}$`), 'That code is not valid'));

export const startCliLoginSchema = z.object({
  body: z.object({
    /** Shown on the approval page, so plain printable ASCII only. */
    deviceName: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[\x20-\x7e]+$/, 'Use plain ASCII characters'),
  }),
});

export const pollCliLoginSchema = z.object({ body: z.object({ deviceCode: z.string().min(1).max(128) }) });
export const userCodeParamSchema = z.object({ params: z.object({ userCode: userCodeSchema }) });
export const approveCliLoginSchema = z.object({ params: z.object({ userCode: userCodeSchema }), body: tokenGrantSchema });

/** What the signed-in user sees before approving. */
export interface PublicCliLoginRequest {
  deviceName: string;
  ipAddress: string | null;
  /** Whether the terminal and this browser reach the API from the same address. */
  sameAddress: boolean;
  requestedAt: string;
  expiresAt: string;
}
