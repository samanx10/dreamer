import { API_BASE_URL } from "./config";
import { clearSessionHint, setSessionHint } from "./session-hint";

let accessToken: string | null = null;
const listeners = new Set<(token: string | null) => void>();

export function setAccessToken(token: string | null) {
  accessToken = token;
  listeners.forEach((listener) => listener(token));
}

export function getAccessToken(): string | null {
  return accessToken;
}

/**
 * Lets the AuthProvider's React state stay in sync with this module's token,
 * including when apiFetch silently refreshes it below — without this, a
 * background refresh would update the token used for API calls but never
 * tell the UI, leaving stale state on screen.
 */
export function onAccessTokenChange(listener: (token: string | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type RefreshOutcome =
  | { ok: true; data: { accessToken: string; user: unknown } }
  | { ok: false; status: number; data: unknown; requestId?: string };

let refreshPromise: Promise<RefreshOutcome> | null = null;
const REFRESH_LOCK = "dreamer-auth-refresh";
const REFRESH_TIMEOUT_MS = 10_000;

async function postRefresh(): Promise<RefreshOutcome> {
  const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
    method: "POST",
    credentials: "include", // sends the httpOnly refreshToken cookie
    // A hung API must not hold the cross-tab lock forever; a timeout is
    // treated like any other network failure (the caller retries).
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  });
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    // Only a definite "no valid session" signs this browser out. A 5xx or a
    // rate limit says nothing about the session, so the hint stays.
    if (res.status === 401) {
      setAccessToken(null);
      clearSessionHint();
    }
    return { ok: false, status: res.status, data, requestId: res.headers.get("x-request-id") ?? undefined };
  }

  setAccessToken(data.accessToken);
  setSessionHint();
  return { ok: true, data };
}

/**
 * Runs fn while holding a lock shared by every tab of this origin. Refresh
 * tokens rotate on use, so two tabs refreshing with the same cookie at once
 * would make one of them fail and look signed out. Serialised, the second
 * tab sends the cookie the first one just received, and both succeed.
 * Browsers without Web Locks (very old ones) just run fn.
 */
function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    // request() resolves with fn's own result once fn settles.
    return navigator.locks.request(REFRESH_LOCK, fn) as unknown as Promise<T>;
  }
  return fn();
}

/**
 * The one way to exchange the refresh cookie for an access token. The boot
 * check in <Providers> and apiFetch's retry both come here, so within a tab
 * concurrent callers share one request (React's dev double-mount included),
 * and across tabs the lock keeps rotations in order.
 */
export function refreshSession(): Promise<RefreshOutcome> {
  refreshPromise ??= withRefreshLock(postRefresh).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

export async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const doFetch = (token: string | null) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...options,
      credentials: "include",
      headers: { ...options.headers, Authorization: token ? `Bearer ${token}` : "" },
    });

  let res = await doFetch(accessToken);

  if (res.status === 401) {
    // .clone() because the body can only be read once — if this isn't a
    // refreshable case, the caller still needs to read the original error.
    const body = await res
      .clone()
      .json()
      .catch(() => null);

    if (body?.code === "TOKEN_EXPIRED") {
      // Concurrent 401s share one refresh (see refreshSession).
      const outcome = await refreshSession().catch(() => null);
      if (outcome?.ok) res = await doFetch(outcome.data.accessToken);
    }
  }

  return res;
}