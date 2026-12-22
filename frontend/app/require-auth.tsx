"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { loginUrlFor } from "@/lib/safe-redirect";
import { useAuth } from "./providers";
import { FullPageSpinner } from "@/components/ui/FullPageSpinner";

/**
 * Wrap any page that requires a logged-in user with this. It's a CLIENT-side
 * check on purpose — see Section 0 for why a proxy.ts cookie check would not
 * actually work for this architecture (the refresh cookie is scoped to the
 * API's own host, not the frontend's).
 */
export function RequireAuth({
  children,
  fallback = <FullPageSpinner />,
}: {
  children: React.ReactNode;
  /** Shown while the session is restored or the redirect to /login runs. */
  fallback?: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    // Come back to the page they asked for once they've signed in.
    if (!loading && !user) router.replace(loginUrlFor(`${window.location.pathname}${window.location.search}`));
  }, [loading, user, router]);

  if (loading || !user) return <>{fallback}</>;

  return <>{children}</>;
}