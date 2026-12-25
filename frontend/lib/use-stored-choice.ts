import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
/** Used when storage is blocked, so the choice still lasts for this visit. */
const memory = new Map<string, string>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

/** A small view preference kept in localStorage. `choices` must include the fallback. */
export function useStoredChoice<T extends string>(key: string, choices: readonly T[], fallback: T): [T, (next: T) => void] {
  const stored = useSyncExternalStore(subscribe, () => read(key), () => null);
  const value = choices.find((choice) => choice === stored) ?? fallback;
  const set = useCallback(
    (next: T) => {
      memory.set(key, next);
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // Kept in memory.
      }
      listeners.forEach((listener) => listener());
    },
    [key],
  );
  return [value, set];
}
