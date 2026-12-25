import { z } from 'zod';

/**
 * Everything a token can be allowed to do. Which route needs which scope is
 * declared in token-api.routes.ts, and nowhere else.
 */
export const API_SCOPES = ['projects:read', 'deployments:read', 'deployments:write', 'env:read', 'env:reveal'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const MAX_ACTIVE_TOKENS_PER_USER = 20;
export const MAX_TOKEN_LIFETIME_DAYS = 365;
export const DEFAULT_TOKEN_LIFETIME_DAYS = 90;

/** Shared by "create a token" and "approve a CLI sign-in". */
export const tokenGrantSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  scopes: z
    .array(z.enum(API_SCOPES))
    .min(1, 'Choose at least one scope')
    .max(API_SCOPES.length)
    .transform((scopes) => API_SCOPES.filter((scope) => scopes.includes(scope))),
  /** null means the token never expires. */
  expiresInDays: z.number().int().min(1).max(MAX_TOKEN_LIFETIME_DAYS).nullable().default(DEFAULT_TOKEN_LIFETIME_DAYS),
});

export const createApiTokenSchema = z.object({ body: tokenGrantSchema });
export const apiTokenIdParamSchema = z.object({ params: z.object({ tokenId: z.uuid() }) });

export type TokenGrant = z.infer<typeof tokenGrantSchema>;
export type ApiTokenSource = 'dashboard' | 'cli';

/** Never contains the token or its hash. */
export interface PublicApiToken {
  id: string;
  name: string;
  /** First characters of the token, e.g. "dr_4fTq9ZxB". */
  hint: string;
  scopes: ApiScope[];
  source: ApiTokenSource;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

/** What requireScope attaches to the request. */
export interface ApiTokenContext {
  id: string;
  name: string;
  scopes: ApiScope[];
  expiresAt: Date | null;
}
