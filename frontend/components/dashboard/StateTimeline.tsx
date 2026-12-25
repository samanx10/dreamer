"use client";

import { Fragment } from "react";
import { Mascot } from "@/components/mascot/Mascot";
import { StatusLight } from "@/components/ui/StatusPill";
import type { DeploymentStatus, StateTransition } from "@/lib/dashboard-types";
import { getDeploymentStatusMeta, isDeploymentInProgress, STUCK_META, stuckQueuedForMs } from "@/lib/deployment-status";
import { formatAbsoluteTime, formatDuration } from "@/lib/format";
import type { StateId } from "@/lib/mascot/engine/states";
import { useRider } from "@/lib/mascot/riders";
import { useNow } from "./use-now";

interface Step {
  key: string;
  status: DeploymentStatus;
  label: string;
  at: string;
  reason: string | null;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Collapses consecutive transitions with the same label (QUEUED then LAUNCHING both read "Queued"). */
function toSteps(transitions: StateTransition[]): Step[] {
  const sorted = [...transitions].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const steps: Step[] = [];
  for (const t of sorted) {
    const label = getDeploymentStatusMeta(t.toStatus).label;
    const last = steps[steps.length - 1];
    if (last && last.label === label) {
      last.status = t.toStatus;
      last.reason = t.reason ?? last.reason;
      continue;
    }
    steps.push({ key: t.id, status: t.toStatus, label, at: t.createdAt, reason: t.reason });
  }
  return steps;
}

/** Reasons are stored with raw deployment ids ("Replaced by deployment 2851f6d4-…") and the API's spelling of canceled. */
function readableReason(reason: string): string {
  return reason.replace(/\bdeployment [0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "another deployment").replace(/\bCancelled\b/g, "Canceled");
}

/** What the rider does at each running step: waits, builds the container, ships it. */
const RIDER: Partial<Record<DeploymentStatus, StateId>> = {
  QUEUED: "thinking",
  LAUNCHING: "thinking",
  BUILDING: "hexagon",
  UPLOADING: "orbit",
  STARTING: "orbit",
  WAKING: "orbit",
};

/**
 * "Queued → Building 1m 12s → Live". Each arrow carries how long the step
 * before it took; the last step ticks while the deployment is still in progress.
 */
export function StateTimeline({
  transitions,
  isCurrent = true,
  riderId,
}: {
  transitions: StateTransition[];
  isCurrent?: boolean;
  /** The deployment's id: while it runs, Oppy rides its current step (and the corner Oppy stays calm for it). */
  riderId?: string;
}) {
  const steps = toSteps(transitions);
  const last = steps[steps.length - 1];
  const running = last ? isDeploymentInProgress(last.status) : false;
  const now = useNow(running);
  // Nothing is working on a stuck deployment, so Oppy doesn't pretend to.
  const stuck = last ? stuckQueuedForMs(last.status, last.at, now) !== null : false;
  const rider = riderId && running && last && !stuck ? RIDER[last.status] : undefined;
  useRider(riderId, Boolean(rider));

  if (steps.length === 0) {
    return <p className="text-body text-text-subtle">No state changes recorded yet.</p>;
  }

  return (
    <ol className="flex w-full items-start overflow-x-auto pb-1" aria-label="Deployment timeline">
      {steps.map((step, i) => {
        const next = steps[i + 1];
        const isLast = !next;
        const meta = isLast && stuck ? STUCK_META : getDeploymentStatusMeta(step.status, isLast ? isCurrent : true);
        const start = new Date(step.at).getTime();
        const durationMs = next ? new Date(next.at).getTime() - start : running ? now - start : null;

        return (
          <Fragment key={step.key}>
            <li className="flex shrink-0 flex-col gap-1">
              <span className="flex items-center gap-2">
                {isLast && rider ? (
                  // Same 8px footprint as the light, so labels and times don't shift.
                  <Mascot size={22} state={rider} className="-mx-[7px] -my-1" />
                ) : (
                  <StatusLight
                    tone={isLast ? (meta.lightTone ?? meta.tone) : "neutral"}
                    kind={isLast ? meta.light : "steady"}
                  />
                )}
                <span className={isLast ? "text-body-strong text-text" : "text-body text-text-muted"}>{meta.label}</span>
                {isLast && running && durationMs !== null && (
                  <span className="text-caption text-text-subtle tabular">{formatDuration(durationMs)}</span>
                )}
              </span>
              <time dateTime={step.at} title={formatAbsoluteTime(step.at)} className="pl-4 text-caption text-text-subtle tabular">
                {timeFormat.format(new Date(step.at))}
              </time>
              {next && durationMs !== null && <span className="sr-only">took {formatDuration(durationMs)}</span>}
              {isLast && step.reason && <span className="max-w-xs pl-4 text-caption text-text-muted">{readableReason(step.reason)}</span>}
            </li>
            {next && (
              <li aria-hidden className="flex min-w-20 flex-1 flex-col items-center gap-1 px-3">
                <span className="flex h-5 w-full items-center">
                  <span className="h-px w-full bg-border-strong" />
                </span>
                <span className="text-caption text-text-subtle tabular">{durationMs !== null ? formatDuration(durationMs) : ""}</span>
              </li>
            )}
          </Fragment>
        );
      })}
    </ol>
  );
}
