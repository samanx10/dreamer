"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./providers";
import { FullPageSpinner } from "@/components/ui/FullPageSpinner";
import { toast } from "@/components/ui/Toaster";
import { DEFAULT_SIGNED_IN_PATH } from "@/lib/safe-redirect";

const APP_PATH = /^\/(dashboard|project)(\/|$)/;

/**
 * Next.js renders this for every unmatched route. Nobody is left on a dead
 * end; where they go depends on whether they're signed in:
 *
 * - Signed in: the dashboard, with a toast saying the page didn't exist.
 * - Signed out, on an app URL (/dashboard/…, /project/…): sign-in. No
 *   ?redirect= back here, since the page doesn't exist and would only send
 *   them to nowhere again after signing in.
 * - Signed out, anywhere else: the landing page.
 * - A missing docs page (also docs' own notFound()): the docs index.
 *
 * Client-side for the same reason as RequireAuth: the session lives in an
 * httpOnly cookie on the API's host, so only the boot refresh knows. While
 * that check runs (or retries because the API is unreachable) this shows a
 * spinner and redirects no one.
 */
export default function NotFound() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const handled = useRef(false);

  useEffect(() => {
    if (loading || handled.current) return;
    handled.current = true;

    // A missing docs page goes to the docs index, signed in or not.
    if (window.location.pathname.startsWith("/docs")) {
      toast("That docs page doesn't exist.");
      router.replace("/docs");
      return;
    }
    if (user) {
      toast("Congrats! You found the void.", {
        description: "That page doesn't exist, so here's your dashboard.",
      });
      router.replace(DEFAULT_SIGNED_IN_PATH);
      return;
    }
    router.replace(APP_PATH.test(window.location.pathname) ? "/login" : "/");
  }, [loading, user, router]);

  return <FullPageSpinner label={loading ? "Dreaming" : user ? "Opening your dashboard" : "Redirecting"} />;
}
