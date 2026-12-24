import { useEffect, useSyncExternalStore } from "react";

/**
 * Deployments whose page shows its own Oppy riding the timeline. One loud
 * mascot per screen: while a deployment has a rider, the corner Oppy leaves
 * that build to it and only reports news (live, failed).
 */
let riders: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function update(next: Set<string>) {
  riders = next;
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

const EMPTY: ReadonlySet<string> = new Set();

export function useRiders(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => riders, () => EMPTY);
}

/** Registers a rider for `deploymentId` while mounted (and while `active`). */
export function useRider(deploymentId: string | undefined, active: boolean) {
  useEffect(() => {
    if (!deploymentId || !active) return;
    update(new Set(riders).add(deploymentId));
    return () => {
      const next = new Set(riders);
      next.delete(deploymentId);
      update(next);
    };
  }, [deploymentId, active]);
}
