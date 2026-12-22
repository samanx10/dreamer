"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useAuth } from "@/app/providers";
import { signOutEverywhere } from "@/lib/dashboard-api";
import { reportError } from "@/lib/mutation";

/** Sign out here, or everywhere (shared by the account menu and the palette). */
export function useSignOut() {
  const { logout } = useAuth();
  const router = useRouter();

  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch (err) {
      reportError("Couldn't sign out", err);
      return;
    }
    router.replace("/login");
  }, [logout, router]);

  /** Throws (already toasted) if the API call fails, so a confirm dialog can stay open. */
  const signOutAll = useCallback(async () => {
    await signOutEverywhere();
    // The refresh cookie is already revoked; clear local auth state too.
    await logout().catch(() => undefined);
    router.replace("/login");
  }, [logout, router]);

  return { signOut, signOutAll };
}
