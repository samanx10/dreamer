import { useSyncExternalStore } from "react";

const STORAGE_KEY = "dreamer-recent-projects";
const MAX_RECENTS = 5;
const EMPTY: string[] = [];

const listeners = new Set<() => void>();
let cache: { raw: string | null; ids: string[] } = { raw: null, ids: EMPTY };

function read(): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.ids;
  let ids: string[] = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_RECENTS);
  } catch {
    ids = EMPTY;
  }
  cache = { raw, ids };
  return ids;
}

/** Moves a project to the front of the recents list (palette "Recent projects"). */
export function recordRecentProject(projectId: string) {
  const next = [projectId, ...read().filter((id) => id !== projectId)].slice(0, MAX_RECENTS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return;
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRecentProjectIds(): string[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
