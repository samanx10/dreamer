"use client";

import { Menu as MenuIcon, Search } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Shortcut } from "@/components/ui/Kbd";
import { focusRing } from "@/components/ui/styles";
import { useModKey } from "@/lib/keyboard";
import { cn } from "@/lib/utils";
import { AppBreadcrumbs } from "./AppBreadcrumbs";
import { NotificationBell } from "./NotificationBell";
import { useShell } from "./shell-context";

function SearchButton() {
  const { setPaletteOpen } = useShell();
  const mod = useModKey();
  return (
    <button
      type="button"
      onClick={() => setPaletteOpen(true)}
      aria-label="Search and run commands"
      aria-keyshortcuts="Meta+K Control+K"
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-2 rounded-control border border-border bg-surface px-2 text-body text-text-subtle",
        "transition-colors duration-instant hover:border-border-strong hover:text-text-muted",
        "sm:w-56 lg:w-64",
        focusRing,
      )}
    >
      <Search width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
      <span className="hidden flex-1 text-left sm:inline">Search or jump to…</span>
      <Shortcut keys={[mod, "K"]} className="hidden sm:inline-flex" />
    </button>
  );
}

export function TopBar() {
  const { setMobileNavOpen, setActionsSlot } = useShell();
  return (
    <header className="sticky top-0 z-topbar flex h-12 shrink-0 items-center gap-2 border-b border-border bg-bg px-4 md:px-6">
      <IconButton icon={MenuIcon} label="Open navigation" className="-ml-1.5 lg:hidden" onClick={() => setMobileNavOpen(true)} />
      <AppBreadcrumbs className="flex-1" />
      <div ref={setActionsSlot} className="flex items-center gap-2 empty:hidden" />
      <SearchButton />
      <NotificationBell />
    </header>
  );
}
