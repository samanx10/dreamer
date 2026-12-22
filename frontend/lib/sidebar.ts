import { useSyncExternalStore } from "react";
import { SIDEBAR_STORAGE_KEY } from "./theme-script";

/**
 * The desktop sidebar's collapsed state lives on <html data-sidebar> (set
 * before paint by the head script) so CSS can size it without a flash; this
 * module keeps React and localStorage in step with it.
 */
const listeners = new Set<() => void>();

function readAttribute(): boolean {
  return document.documentElement.getAttribute("data-sidebar") === "collapsed";
}

function write(collapsed: boolean) {
  const root = document.documentElement;
  if (collapsed) root.setAttribute("data-sidebar", "collapsed");
  else root.removeAttribute("data-sidebar");
  listeners.forEach((listener) => listener());
}

/** Applies the stored value (soft navigations into the app skip the head script). */
export function syncSidebarFromStorage() {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
  } catch {
    stored = null;
  }
  write(stored === "collapsed");
}

export function setSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "collapsed" : "expanded");
  } catch {
    // Still applied for this page view.
  }
  write(collapsed);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** ⌘B / Ctrl+B and the palette's "Toggle sidebar". */
export function toggleSidebarCollapsed() {
  setSidebarCollapsed(!readAttribute());
}

export function useSidebarCollapsed(): boolean {
  return useSyncExternalStore(subscribe, readAttribute, () => false);
}
