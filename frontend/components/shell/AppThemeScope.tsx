"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { syncSidebarFromStorage } from "@/lib/sidebar";
import { enterAppTheme } from "@/lib/theme";

/**
 * Marks <html> as "in app" (token body colours, stored theme, scrollbars)
 * before paint, also on soft navigations where the head script doesn't run.
 * Leaving the app restores the always-dark marketing theme.
 */
export function AppThemeScope({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    syncSidebarFromStorage();
    return enterAppTheme();
  }, []);
  return <>{children}</>;
}
