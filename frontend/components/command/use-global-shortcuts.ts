"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { getProjectIdFromPath, PROJECT_SECTIONS, projectSectionHref } from "@/components/shell/nav-config";
import { useShell } from "@/components/shell/shell-context";
import { isInsideOverlay, isTypingTarget, readPaletteKey } from "@/lib/keyboard";
import { toggleSidebarCollapsed } from "@/lib/sidebar";

const SEQUENCE_TIMEOUT_MS = 1500;

/**
 * ⌘K / Ctrl+K toggles the palette everywhere. ⌘B / Ctrl+B toggles the
 * sidebar, and single keys (/, ?, N, G then a letter) are ignored while
 * typing in a field or inside an open overlay.
 */
export function useGlobalShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const { paletteOpen, setPaletteOpen, shortcutsOpen, setShortcutsOpen } = useShell();
  const pendingG = useRef<number | null>(null);

  useEffect(() => {
    const projectId = getProjectIdFromPath(pathname);

    function runSequence(key: string): boolean {
      if (key === "p") {
        router.push("/dashboard");
        return true;
      }
      if (!projectId) return false;
      const section = PROJECT_SECTIONS.find((s) => s.shortcut?.toLowerCase() === key);
      if (!section) return false;
      router.push(projectSectionHref(projectId, section.segment));
      return true;
    }

    function onKeyDown(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      const paletteKey = readPaletteKey(event);
      if (paletteKey) {
        event.preventDefault();
        // Held a moment too long, the key repeats. Toggling again would close
        // the palette, and what is typed next would be lost or run as shortcuts.
        if (paletteKey === "toggle") setPaletteOpen(!paletteOpen);
        return;
      }
      if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "b") {
        // Leave ⌘B to fields (bold) and to open dialogs or the palette.
        if (paletteOpen || shortcutsOpen || event.repeat) return;
        if (isTypingTarget(event.target) || isInsideOverlay(event.target)) return;
        event.preventDefault();
        toggleSidebarCollapsed();
        return;
      }
      if (mod || event.altKey || event.defaultPrevented || event.repeat) return;
      if (isTypingTarget(event.target) || isInsideOverlay(event.target)) return;

      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

      if (pendingG.current !== null) {
        const fresh = Date.now() - pendingG.current < SEQUENCE_TIMEOUT_MS;
        pendingG.current = null;
        if (fresh && runSequence(key)) {
          event.preventDefault();
          return;
        }
      }

      if (event.key === "/") {
        event.preventDefault();
        setPaletteOpen(true);
      } else if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (key === "n" && !event.shiftKey) {
        event.preventDefault();
        router.push("/dashboard/new");
      } else if (key === "g" && !event.shiftKey) {
        pendingG.current = Date.now();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pathname, router, paletteOpen, setPaletteOpen, shortcutsOpen, setShortcutsOpen]);
}
