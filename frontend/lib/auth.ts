import { API_BASE_URL } from "./config";
import { apiFetch, refreshSession, setAccessToken } from "./api-client";
import { clearSessionHint, setSessionHint } from "./session-hint";
import { ApiError, extractRequestId } from "./api-error";

// Mirrors PublicUser in api-server/src/auth/auth.types.ts — keep in sync.
// Single-admin setup: no GitHub login or email verification; hasGitToken
// reflects the stored personal access token instead.
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  hasGitToken: boolean;
}

interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

async function parseAuthResponse(res: Response): Promise<AuthResponse> {
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError(data?.error ?? "Something went wrong. Please try again.", data?.code, extractRequestId(data, res));
  }

  return data as AuthResponse;
}

/**
 * GET /api/auth/setup-status: unauthenticated, safe to call before any
 * sign-in. Decides whether the app shows the one-time setup screen or the
 * normal sign-in screen.
 */
export async function getSetupStatus(): Promise<{ complete: boolean }> {
  const res = await fetch(`${API_BASE_URL}/api/auth/setup-status`);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? "Failed to check setup status.", data?.code, extractRequestId(data, res));
  return data as { complete: boolean };
}

/**
 * POST /api/auth/setup: creates the single admin account. It only ever
 * succeeds once (the server answers 409 after that), and signs the new
 * admin in straight away.
 */
export async function setup(name: string, email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE_URL}/api/auth/setup`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });

  const data = await parseAuthResponse(res);
  setAccessToken(data.accessToken);
  setSessionHint();
  return data;
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  const data = await parseAuthResponse(res);
  setAccessToken(data.accessToken);
  setSessionHint();
  return data;
}

/** A failed refresh. status 401 means "no valid session"; anything else is transient. */
export class RefreshError extends ApiError {
  constructor(message: string, code: string | undefined, requestId: string | undefined, public readonly status: number) {
    super(message, code, requestId);
    this.name = "RefreshError";
  }
}

/** Exchanges the httpOnly refresh cookie for a fresh access token, on every app boot. */
export async function refresh(): Promise<AuthResponse> {
  const outcome = await refreshSession();
  if (!outcome.ok) {
    const data = outcome.data as { error?: string; code?: string; requestId?: string } | null;
    throw new RefreshError(
      data?.error ?? "Your session has ended. Please sign in again.",
      data?.code,
      data?.requestId ?? outcome.requestId,
      outcome.status,
    );
  }
  return outcome.data as AuthResponse;
}

export async function getMe(): Promise<AuthUser> {
  const res = await apiFetch("/api/auth/me");
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? "Failed to load account.", data?.code, extractRequestId(data, res));
  return data.user as AuthUser;
}

export async function logout(): Promise<void> {
  await fetch(`${API_BASE_URL}/api/auth/logout`, {
    method: "POST",
    credentials: "include",
  });
  setAccessToken(null);
  clearSessionHint();
}

/** "Sign out of all devices" — exercises requireAuth on the API via apiFetch. */
export async function logoutAll(): Promise<void> {
  await apiFetch("/api/auth/logout-all", { method: "POST" });
  setAccessToken(null);
  clearSessionHint();
}

// Mirrors PublicSession from the API's src/auth/auth.types.ts.
export interface AuthSession {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastUsedAt: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export async function listSessions(): Promise<AuthSession[]> {
  const res = await apiFetch("/api/auth/sessions");
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? "Failed to load sessions.", data?.code, extractRequestId(data, res));
  return data.sessions;
}

export async function revokeSession(sessionId: string): Promise<void> {
  const res = await apiFetch(`/api/auth/sessions/${sessionId}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(data?.error ?? "Failed to revoke session.", data?.code, extractRequestId(data, res));
  }
}

export interface ChangePasswordInput {
  currentPassword?: string;
  newPassword: string;
}

export async function changePassword(input: ChangePasswordInput): Promise<void> {
  const res = await apiFetch("/api/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(data?.error ?? "Failed to change password.", data?.code, extractRequestId(data, res));
  }
}

// Git personal access token (Account > Git). Write-only from the client:
// AuthUser only reports hasGitToken, never the token itself.

export async function setGitToken(personalAccessToken: string): Promise<void> {
  const res = await apiFetch("/api/auth/git-token", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ personalAccessToken }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(data?.error ?? "Failed to save the git token.", data?.code, extractRequestId(data, res));
  }
}

export async function clearGitToken(): Promise<void> {
  const res = await apiFetch("/api/auth/git-token", { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(data?.error ?? "Failed to remove the git token.", data?.code, extractRequestId(data, res));
  }
}
