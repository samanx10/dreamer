"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { onAccessTokenChange, setAccessToken as setClientAccessToken } from "../lib/api-client";
import * as authApi from "../lib/auth";
import { hasSessionHint, subscribeSessionHint } from "../lib/session-hint";
import type { AuthUser } from "../lib/auth";

interface AuthContextType {
  user: AuthUser | null;
  accessToken: string | null;
  /** True until the API has answered whether there's a session (a network failure keeps it true). */
  loading: boolean;
  /** The API couldn't be reached while checking the session; retrying in the background. */
  reconnecting: boolean;
  /**
   * Whether the one-time admin account exists. null until the API has
   * answered, so nothing redirects to /setup or /login on a guess.
   */
  setupComplete: boolean | null;
  login: (email: string, password: string) => Promise<void>;
  /** Creates the single admin account and signs them in. Only ever succeeds once. */
  setup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Re-fetches the signed-in user after an in-place change, e.g. saving or removing the git token. */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <Providers>");
  return ctx;
}

export function Providers({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessTokenState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [setupComplete, setSetupComplete] = useState<boolean | null>(null);

  // api-client.ts is the single source of truth for the in-memory access
  // token (apiFetch reads it directly from there for every request). This
  // keeps this component's state — and therefore every re-render that
  // depends on it — in sync whenever that token changes, including from
  // apiFetch's own silent background refresh, not just from calls made here.
  useEffect(() => onAccessTokenChange(setAccessTokenState), []);

  /**
   * One session check. Only the API answering 401 means "signed out"; a
   * network error, 5xx or rate limit says nothing about the session, so the
   * user is left as they were and the caller decides whether to retry.
   */
  const checkSession = useCallback(async (): Promise<"signed-in" | "signed-out" | "unreachable"> => {
    try {
      const data = await authApi.refresh();
      setUser(data.user);
      return "signed-in";
    } catch (err) {
      if (err instanceof authApi.RefreshError && err.status === 401) {
        setUser(null);
        return "signed-out";
      }
      return "unreachable";
    }
  }, []);

  /**
   * The boot check: the session and whether setup is done, in parallel.
   * A signed-in admin implies setup is done. If the setup status can't be
   * read while signed out, the API counts as unreachable and is retried, so
   * a fresh install is never sent to /login (or a set-up one to /setup) by
   * mistake.
   */
  const checkBoot = useCallback(async (): Promise<"signed-in" | "signed-out" | "unreachable"> => {
    const [session, status] = await Promise.all([
      checkSession(),
      authApi.getSetupStatus().catch(() => null),
    ]);
    if (session === "signed-in") {
      setSetupComplete(true);
      return session;
    }
    if (session === "unreachable" || status === null) return "unreachable";
    setSetupComplete(status.complete);
    return session;
  }, [checkSession]);

  // On first load, turn an existing httpOnly refresh cookie into a fresh
  // access token — this is what keeps someone logged in across a page
  // reload without ever putting a token in localStorage. Until the API gives
  // a definite answer, loading stays true, so no guard redirects anyone:
  // an unreachable API retries with backoff (immediately when the browser
  // comes back online) instead of bouncing a signed-in user to sign-in.
  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function run() {
      timer = undefined;
      const result = await checkBoot();
      if (cancelled) return;
      if (result === "unreachable") {
        setReconnecting(true);
        attempt += 1;
        timer = setTimeout(run, Math.min(10_000, 500 * 2 ** attempt));
        return;
      }
      setReconnecting(false);
      setLoading(false);
    }

    function retryNow() {
      if (timer === undefined) return;
      clearTimeout(timer);
      void run();
    }

    void run();
    window.addEventListener("online", retryNow);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener("online", retryNow);
    };
  }, [checkBoot]);

  // Keep every tab in step with the session. The hint is cleared whenever
  // the API rejects the session (sign-out here or in another tab, "sign out
  // everywhere" from another device, an expired session) and set on any
  // sign-in, so following it means:
  // - hint gone while signed in: drop the in-memory session; RequireAuth
  //   then sends this tab to sign-in, coming back to the same page.
  // - hint appears while signed out (signed in in another tab): check, so a
  //   sign-in page left open moves on to the dashboard by itself.
  useEffect(() => {
    return subscribeSessionHint(() => {
      if (loading) return;
      const hinted = hasSessionHint();
      if (!hinted && user) {
        setClientAccessToken(null);
        setUser(null);
      } else if (hinted && !user) {
        void checkSession();
      }
    });
  }, [loading, user, checkSession]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await authApi.login(email, password);
    setUser(data.user);
    // Signing in is itself a definite answer, even if the boot check is still retrying.
    setReconnecting(false);
    setLoading(false);
  }, []);

  const setup = useCallback(async (name: string, email: string, password: string) => {
    const data = await authApi.setup(name, email, password);
    setUser(data.user);
    setSetupComplete(true);
    setReconnecting(false);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setClientAccessToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    setUser(await authApi.getMe());
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        loading,
        reconnecting,
        setupComplete,
        login,
        setup,
        logout,
        refreshUser,
      }}
    >
      {children}
      {reconnecting && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-control border border-border bg-surface-raised px-3 py-2 text-body text-text-muted shadow-popover"
        >
          Can&apos;t reach Dreamer. Reconnecting…
        </div>
      )}
    </AuthContext.Provider>
  );
}
