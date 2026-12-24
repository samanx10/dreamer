import type { Deployment, RollbackMode } from "./dashboard-types";

/**
 * Deploy actions the user took in this tab (Deploy, Redeploy, the wizard, the
 * palette, roll back, promote, stop). lib/dashboard-api.ts emits them after the
 * API accepts the action; the shell's DeployWatcher follows the new deployment
 * over its socket. Like projects-events.ts, it keeps the API module free of React.
 */
export type DeploymentEvent =
  | { kind: "started"; deployment: Deployment }
  | { kind: "rolledBack"; deployment: Deployment; mode: RollbackMode }
  | { kind: "promoted"; deployment: Deployment }
  | { kind: "stopped"; deployment: Deployment };

const listeners = new Set<(event: DeploymentEvent) => void>();

export function notifyDeploymentEvent(event: DeploymentEvent) {
  listeners.forEach((listener) => listener(event));
}

export function onDeploymentEvent(listener: (event: DeploymentEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
