import { useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY } from "./theme-script";

export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "System" },
];

const listeners = new Set<() => void>();
const LIGHT_QUERY = "(prefers-color-scheme: light)";

function isPreference(value: unknown): value is ThemePreference {
  return value === "dark" || value === "light" || value === "system";
}

export function getThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isPreference(stored)) return stored;
  } catch {
    // Storage blocked (private mode, sandboxed iframe): fall back to the default.
  }
  return "dark";
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") {
    return window.matchMedia(LIGHT_QUERY).matches ? "light" : "dark";
  }
  return preference;
}

function emit() {
  listeners.forEach((listener) => listener());
}

function isInApp() {
  return document.documentElement.hasAttribute("data-app");
}

/** Writes the resolved theme to <html data-theme>. No-op outside the app, which is always dark. */
export function applyTheme(preference: ThemePreference = getThemePreference()) {
  if (!isInApp()) return;
  document.documentElement.setAttribute("data-theme", resolveTheme(preference));
}

export function setThemePreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Not persisted, but still applied for this page view.
  }
  applyTheme(preference);
  emit();
}

/**
 * Called by the app shell when it mounts: marks <html> as "in app" (token
 * body colours and scrollbars), applies the stored theme, and follows the OS
 * live while the preference is "system". The returned cleanup restores the
 * always-dark marketing theme when the user leaves the app.
 */
export function enterAppTheme(): () => void {
  const root = document.documentElement;
  root.setAttribute("data-app", "");
  applyTheme();
  emit();

  const media = window.matchMedia(LIGHT_QUERY);
  const onSystemChange = () => {
    if (getThemePreference() === "system") {
      applyTheme("system");
      emit();
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    applyTheme();
    emit();
  };

  media.addEventListener("change", onSystemChange);
  window.addEventListener("storage", onStorage);

  return () => {
    media.removeEventListener("change", onSystemChange);
    window.removeEventListener("storage", onStorage);
    root.removeAttribute("data-app");
    root.setAttribute("data-theme", "dark");
    emit();
  };
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getServerPreference = (): ThemePreference => "dark";

/** The stored preference (dark | light | system), re-rendering when it changes. */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeTheme, getThemePreference, getServerPreference);
}

/** The theme actually painted (system resolved to dark or light). */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(
    subscribeTheme,
    () => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"),
    () => "dark",
  );
}
