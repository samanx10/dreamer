import { apiFetch } from "./api-client";
import { ApiError, extractRequestId } from "./api-error";
import { runMutation } from "./mutation";

// Mirrors src/api-tokens/api-token.types.ts and src/cli-login/cli-login.types.ts in the API.
export type ApiScope = "projects:read" | "deployments:read" | "deployments:write" | "env:read" | "env:reveal";

export interface ApiToken {
  id: string;
  name: string;
  /** The first characters, to tell tokens apart. */
  hint: string;
  scopes: ApiScope[];
  source: "dashboard" | "cli";
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface TokenGrant {
  name: string;
  scopes: ApiScope[];
  /** null means it never expires. */
  expiresInDays: number | null;
}

export interface CliLoginRequest {
  deviceName: string;
  ipAddress: string | null;
  /** The request came from the same address as this browser. */
  sameAddress: boolean;
  requestedAt: string;
  expiresAt: string;
}

export const MAX_TOKEN_NAME_LENGTH = 64;

export const SCOPES: { id: ApiScope; label: string; description: string }[] = [
  { id: "projects:read", label: "See projects", description: "Names, repositories and build settings." },
  { id: "deployments:read", label: "See deployments", description: "Status, history and build logs." },
  { id: "deployments:write", label: "Deploy", description: "Start, stop, promote and roll back deployments." },
  { id: "env:read", label: "See variable names", description: "Values stay hidden." },
  { id: "env:reveal", label: "Read secret values", description: "Needed for dreamer env pull. Every read is logged." },
];

async function send<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await apiFetch(path, {
    method,
    ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? "The request failed. Try again.", data?.code, extractRequestId(data, res));
  return data as T;
}

export async function listApiTokens(): Promise<ApiToken[]> {
  return (await send<{ apiTokens: ApiToken[] }>("/api/tokens")).apiTokens;
}

/** `token` is only ever in this response. Keep it in component state, never in storage. */
export function createApiToken(grant: TokenGrant): Promise<{ token: string; apiToken: ApiToken }> {
  return runMutation({
    action: () => send<{ token: string; apiToken: ApiToken }>("/api/tokens", "POST", grant),
    success: null, // the dialog shows the token
    error: "Couldn't create the token",
  });
}

export function revokeApiToken(token: ApiToken): Promise<void> {
  return runMutation({
    action: () => send<void>(`/api/tokens/${token.id}`, "DELETE"),
    success: `Revoked ${token.name}`,
    error: "Couldn't revoke the token",
  });
}

const requestPath = (code: string) => `/api/cli/login/requests/${encodeURIComponent(code)}`;

export async function getCliLoginRequest(code: string): Promise<CliLoginRequest> {
  return (await send<{ request: CliLoginRequest }>(requestPath(code))).request;
}

export function approveCliLogin(code: string, grant: TokenGrant): Promise<void> {
  return runMutation({
    action: () => send<void>(`${requestPath(code)}/approve`, "POST", grant),
    success: null, // the page shows the result
    error: "Couldn't approve the sign-in",
  });
}

export function denyCliLogin(code: string): Promise<void> {
  return runMutation({
    action: () => send<void>(`${requestPath(code)}/deny`, "POST"),
    success: null,
    error: "Couldn't refuse the sign-in",
  });
}
