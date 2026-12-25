"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { CommandPalette } from "@/components/command/CommandPalette";
import { ShortcutSheet } from "@/components/command/ShortcutSheet";
import { useGlobalShortcuts } from "@/components/command/use-global-shortcuts";
import { DeployWatcher } from "@/components/mascot/DeployWatcher";
import { MascotProvider } from "@/components/mascot/mascot-context";
import { OppyDock } from "@/components/mascot/OppyDock";
import { TooltipProvider } from "@/components/ui/Tooltip";
import { setMutationNavigator } from "@/lib/mutation";
import { NotificationsProvider } from "@/lib/notifications-context";
import { useSidebarCollapsed } from "@/lib/sidebar";
import { LiveUpdates } from "./LiveUpdates";
import { MobileNav } from "./MobileNav";
import { ShellProvider } from "./shell-context";
import { SidebarNav } from "./SidebarNav";
import { TopBar } from "./TopBar";

function ShellFrame({ children }: { children: ReactNode }) {
  const collapsed = useSidebarCollapsed();
  const router = useRouter();

  useGlobalShortcuts();
  useEffect(() => setMutationNavigator((href) => router.push(href)), [router]);

  return (
    <div className="flex min-h-dvh bg-bg text-text">
      <a
        href="#main"
        className="sr-only z-tooltip rounded-control bg-accent px-3 py-2 text-body-strong text-on-accent focus:not-sr-only focus:fixed focus:left-4 focus:top-2"
      >
        Skip to content
      </a>
      <aside
        data-desktop-sidebar
        aria-label="Sidebar"
        className="sticky top-0 z-sidebar hidden h-dvh w-60 shrink-0 border-r border-border bg-surface transition-[width] duration-base ease-enter motion-reduce:transition-none lg:block collapsed:w-14"
      >
        <SidebarNav collapsed={collapsed} showCollapseToggle />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main id="main" tabIndex={-1} className="flex-1 px-4 pt-6 pb-24 outline-hidden md:px-6">
          <div className="mx-auto w-full max-w-content">{children}</div>
        </main>
      </div>
      <MobileNav />
      <LiveUpdates />
      <DeployWatcher />
      <OppyDock />
      <CommandPalette />
      <ShortcutSheet />
    </div>
  );
}

/**
 * The persistent app shell for /dashboard/* and /project/*: mounted once by
 * app/(app)/layout.tsx, so moving between pages never remounts it.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ShellProvider>
      <NotificationsProvider>
        <MascotProvider>
          <TooltipProvider>
            <ShellFrame>{children}</ShellFrame>
          </TooltipProvider>
        </MascotProvider>
      </NotificationsProvider>
    </ShellProvider>
  );
}
