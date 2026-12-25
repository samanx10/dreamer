"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/providers";
import { FullPageSpinner } from "@/components/ui/FullPageSpinner";
import { hasSessionHint, subscribeSessionHint } from "@/lib/session-hint";
import { safeRedirect } from "@/lib/safe-redirect";

export function useSessionHint(): boolean {
  return useSyncExternalStore(subscribeSessionHint, hasSessionHint, () => false);
}

/**
 * Wraps a page only signed-out visitors should see (sign in, setup). A signed-in visitor is sent to ?redirect= (if it's a safe path on
 * this site) or the dashboard.
 *
 * While the boot session check runs, a browser that had a session sees a
 * spinner instead of the page, so nobody who is signed in is shown a
 * sign-in form. The server still renders the page (search engines and
 * first-time visitors get it straight away); the inline script in the root
 * layout hides it before paint when the session hint is set.
 */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const hinted = useSessionHint();
  const router = useRouter();

  const signedIn = !loading && Boolean(user);
  const holding = signedIn || (loading && hinted);

  const sent = useRef(false);
  useEffect(() => {
    if (!signedIn || sent.current) return;
    sent.current = true;
    router.replace(safeRedirect(new URLSearchParams(window.location.search).get("redirect")));
  }, [signedIn, router]);

  // Hand control from the pre-paint script to React once it has decided.
  useEffect(() => {
    if (!holding) document.documentElement.removeAttribute("data-auth-pending");
  }, [holding]);

  if (holding) return <FullPageSpinner label={signedIn ? "Opening your dashboard" : "Dreaming"} />;
  return <div data-guest-only className="contents">{children}</div>;
}
