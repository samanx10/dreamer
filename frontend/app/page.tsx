"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { FullPageSpinner } from "@/components/ui/FullPageSpinner";
import { useAuth } from "./providers";

/**
 * The self-hosted build has no landing page: "/" only sends you on. A fresh
 * install goes to the one-time setup, a signed-in admin to the dashboard,
 * everyone else to sign in. Waits for the API's answer instead of guessing.
 */
export default function Home() {
  const router = useRouter();
  const { user, loading, setupComplete } = useAuth();

  useEffect(() => {
    if (loading || setupComplete === null) return;
    if (!setupComplete) router.replace("/setup");
    else if (user) router.replace("/dashboard");
    else router.replace("/login");
  }, [loading, setupComplete, user, router]);

  return <FullPageSpinner label="Dreaming" />;
}
