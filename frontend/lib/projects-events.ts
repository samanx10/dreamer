/**
 * Mutations that change the project list (create, rename, delete, deploy)
 * call notifyProjectsChanged(); ProjectsProvider listens and refetches.
 * Keeps lib/dashboard-api.ts free of React context.
 */
const listeners = new Set<() => void>();

export function notifyProjectsChanged() {
  listeners.forEach((listener) => listener());
}

export function onProjectsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
