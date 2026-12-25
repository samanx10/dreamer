import { useEffect, useRef } from "react";
import type { DeploymentStatus } from "./dashboard-types";

/** The API's `deployment` socket event (DeploymentChange in its src/realtime/deployment-events.ts). */
export interface DeploymentChangedEvent {
  type: "deployment.changed";
  projectId: string;
  deploymentId: string;
  status: DeploymentStatus;
  url: string | null;
  triggeredBy: string | null;
}

/** Local only: the connection was down, so anything may have changed. */
export interface ResyncEvent {
  type: "resync";
}

export type UserEvent = DeploymentChangedEvent | ResyncEvent;

/** What the shell's one user socket (components/shell/LiveUpdates.tsx) hears, for any component to react to. */
const listeners = new Set<(event: UserEvent) => void>();

export function notifyUserEvent(event: UserEvent) {
  listeners.forEach((listener) => listener(event));
}

export function onUserEvent(listener: (event: UserEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribes while mounted; the listener may change on every render. */
export function useUserEvents(listener: (event: UserEvent) => void) {
  const ref = useRef(listener);
  useEffect(() => {
    ref.current = listener;
  });
  useEffect(() => onUserEvent((event) => ref.current(event)), []);
}

/** Does this event mean the project's data is out of date? */
export function affectsProject(event: UserEvent, projectId: string): boolean {
  return event.type === "resync" || event.projectId === projectId;
}
