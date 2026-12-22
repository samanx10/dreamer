import type { DeploymentStatus } from "@/lib/dashboard-types";
import { getDeploymentStatusMeta, STUCK_META, stuckQueuedForMs, type StatusLightKind, type StatusTone } from "@/lib/deployment-status";
import { formatElapsed } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tooltip } from "./Tooltip";

const LIGHT_COLOR: Record<StatusTone, string> = {
  neutral: "text-text-subtle",
  accent: "text-accent",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

const PILL: Record<StatusTone, string> = {
  neutral: "bg-surface-hover text-text-muted",
  accent: "bg-accent-subtle text-accent",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

/**
 * The signature status light: pulses while a deployment is in progress,
 * steady when settled, hollow when stopped or canceled. Static under
 * reduced motion (a soft ring instead of the pulse). Decorative: pair it
 * with a text label.
 */
export function StatusLight({
  tone,
  kind,
  className,
}: {
  tone: StatusTone;
  kind: StatusLightKind;
  className?: string;
}) {
  return <span aria-hidden data-kind={kind} className={cn("status-light", LIGHT_COLOR[tone], className)} />;
}

export interface StatusPillProps {
  status: DeploymentStatus;
  /** false renders RUNNING as "Ready" (built and healthy, but not the deployment serving traffic). */
  isCurrent?: boolean;
  /** "pill" has a tinted background; "plain" is the light plus label, for dense rows and menus. */
  variant?: "pill" | "plain";
  /** When the deployment was queued; a QUEUED one waiting past 15 minutes reads "Stuck". */
  queuedSince?: string;
  className?: string;
}

/** The single status component (DESIGN_SYSTEM §9). Mapping lives in lib/deployment-status.ts. */
export function StatusPill({ status, isCurrent = true, variant = "pill", queuedSince, className }: StatusPillProps) {
  const stuckFor = stuckQueuedForMs(status, queuedSince);
  const meta = stuckFor !== null ? STUCK_META : getDeploymentStatusMeta(status, isCurrent);
  const pill = (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-caption font-medium",
        variant === "pill" ? cn("h-5 rounded-chip px-1.5", PILL[meta.tone]) : "text-text-muted",
        className,
      )}
    >
      <StatusLight tone={meta.lightTone ?? meta.tone} kind={meta.light} />
      {meta.label}
      {stuckFor !== null && <span className="sr-only">, queued for {formatElapsed(stuckFor)}, the build never started</span>}
    </span>
  );
  if (stuckFor === null) return pill;
  return <Tooltip content={`Queued for ${formatElapsed(stuckFor)} — the build never started`}>{pill}</Tooltip>;
}
