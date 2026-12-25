import type { DeploymentStatus } from "./dashboard-types";

/** "accent" is Ready (built, healthy, not serving), kept apart from Live's success green. */
export type StatusTone = "neutral" | "accent" | "success" | "warning" | "danger";

/**
 * The status light (design/04-creative-direction.md signature):
 * pulse while in progress, steady when settled, hollow when stopped or canceled.
 */
export type StatusLightKind = "pulse" | "steady" | "hollow";

export interface DeploymentStatusMeta {
  label: string;
  tone: StatusTone;
  light: StatusLightKind;
  /** Colour of the light when it differs from the label tone. */
  lightTone?: StatusTone;
}

/** DESIGN_SYSTEM.md §9 StatusPill mapping. The single source for status labels and tones. */
export const DEPLOYMENT_STATUS_META: Record<DeploymentStatus, DeploymentStatusMeta> = {
  QUEUED: { label: "Queued", tone: "neutral", light: "steady" },
  LAUNCHING: { label: "Queued", tone: "neutral", light: "steady" },
  BUILDING: { label: "Building", tone: "warning", light: "pulse" },
  UPLOADING: { label: "Uploading", tone: "warning", light: "pulse" },
  STARTING: { label: "Starting", tone: "warning", light: "pulse" },
  WAKING: { label: "Waking", tone: "warning", light: "pulse" },
  RUNNING: { label: "Live", tone: "success", light: "steady" },
  READY: { label: "Ready", tone: "accent", light: "steady" },
  SLEEPING: { label: "Sleeping", tone: "neutral", light: "steady" },
  STOPPED: { label: "Stopped", tone: "neutral", light: "hollow" },
  CANCELLED: { label: "Canceled", tone: "neutral", light: "hollow" },
  FAILED: { label: "Failed", tone: "danger", light: "steady" },
  ERROR: { label: "Error", tone: "danger", light: "steady" },
};

/** A QUEUED or LAUNCHING row older than this almost certainly has no build behind it. */
export const STUCK_QUEUED_MS = 15 * 60 * 1000;

/** Shown instead of "Queued" once a deployment has waited past STUCK_QUEUED_MS. */
export const STUCK_META: DeploymentStatusMeta = { label: "Stuck", tone: "neutral", light: "steady" };

/** How long a deployment that hasn't started building has waited, once that is past STUCK_QUEUED_MS; null otherwise. */
export function stuckQueuedForMs(status: DeploymentStatus, queuedSince: string | undefined, now = Date.now()): number | null {
  if ((status !== "QUEUED" && status !== "LAUNCHING") || !queuedSince) return null;
  const waited = now - new Date(queuedSince).getTime();
  return waited > STUCK_QUEUED_MS ? waited : null;
}

export const ALL_DEPLOYMENT_STATUSES = Object.keys(DEPLOYMENT_STATUS_META) as DeploymentStatus[];

const UNKNOWN_META: DeploymentStatusMeta = { label: "Unknown", tone: "neutral", light: "hollow" };

export function getDeploymentStatusMeta(status: DeploymentStatus, isCurrent = true): DeploymentStatusMeta {
  const meta = DEPLOYMENT_STATUS_META[status] ?? UNKNOWN_META;
  // A RUNNING deployment that isn't the one serving traffic reads "Ready".
  if (status === "RUNNING" && !isCurrent) return DEPLOYMENT_STATUS_META.READY;
  return meta;
}

export function isDeploymentInProgress(status: DeploymentStatus): boolean {
  return DEPLOYMENT_STATUS_META[status]?.light === "pulse" || status === "QUEUED" || status === "LAUNCHING";
}
