"use client";

import { GitBranch } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import { focusRingInset } from "@/components/ui/styles";
import type { Deployment } from "@/lib/dashboard-types";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DeploymentMenu } from "./DeploymentMenu";
import { firstLine, triggerLabel } from "./deployment-display";

// One column rhythm for the header, rows and skeletons.
const COL = {
  status: "w-20 shrink-0",
  slug: "hidden w-40 shrink-0 md:block",
  commit: "min-w-0 flex-1",
  branch: "hidden w-32 shrink-0 lg:flex",
  author: "hidden w-28 shrink-0 xl:block",
  duration: "hidden w-16 shrink-0 text-right sm:block",
  age: "w-16 shrink-0 text-right",
};

const rowLayout = "flex min-w-0 items-center gap-3 pr-12 pl-3 sm:gap-4";

export function DeploymentListHeader() {
  return (
    <div aria-hidden className={cn(rowLayout, "h-8 border-b border-border-strong text-caption text-text-subtle")}>
      <span className={COL.status}>Status</span>
      <span className={COL.slug}>Deployment</span>
      <span className={COL.commit}>Commit</span>
      <span className={COL.branch}>Branch</span>
      <span className={COL.author}>Author</span>
      <span className={COL.duration}>Duration</span>
      <span className={COL.age}>Created</span>
    </div>
  );
}

/** A 44px deployment row. The row is one link; the actions menu is its sibling. */
export function DeploymentListRow({
  projectId,
  deployment,
  activeDeploymentId,
  onChanged,
}: {
  projectId: string;
  deployment: Deployment;
  activeDeploymentId: string | null;
  onChanged?: (updated: Deployment) => void;
}) {
  const commit = firstLine(deployment.commitMessage);

  return (
    <div className="relative">
      <Link
        href={`/project/${projectId}/deployments/${deployment.id}`}
        className={cn(rowLayout, "h-11 text-body transition-colors duration-instant hover:bg-surface-hover", focusRingInset)}
      >
        <span className={cn(COL.status, "flex")}>
          <StatusPill status={deployment.status} isCurrent={deployment.id === activeDeploymentId} queuedSince={deployment.queuedAt} />
        </span>
        <span className={cn(COL.slug, "truncate font-mono text-caption text-text-muted")}>{deployment.slug}</span>
        <span className={cn(COL.commit, "flex items-baseline gap-2")}>
          <span className="truncate text-text">{commit ?? <span className="text-text-subtle">No commit message</span>}</span>
          {deployment.triggeredBy !== "manual" && deployment.triggeredBy !== "webhook" && (
            <span className="hidden shrink-0 text-caption text-text-subtle sm:inline">{triggerLabel(deployment.triggeredBy)}</span>
          )}
          {deployment.isPinned && <Badge outline className="self-center">Pinned</Badge>}
          {deployment.outputDeletedAt && (
            <span className="hidden shrink-0 text-caption text-text-subtle sm:inline">Output removed</span>
          )}
        </span>
        <span className={cn(COL.branch, "min-w-0 items-center gap-1 text-caption text-text-muted")}>
          <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
          <span className="truncate font-mono">{deployment.branch}</span>
        </span>
        <span className={cn(COL.author, "truncate text-caption text-text-muted")}>
          {deployment.commitAuthor ?? <span className="text-text-subtle">Unknown</span>}
        </span>
        <span className={cn(COL.duration, "text-caption text-text-muted tabular")}>
          {deployment.buildDurationMs != null ? formatDuration(deployment.buildDurationMs) : <span className="text-text-subtle">—</span>}
        </span>
        <RelativeTime date={deployment.createdAt} className={cn(COL.age, "text-caption text-text-subtle")} />
      </Link>
      <div className="absolute top-1/2 right-2 -translate-y-1/2">
        <DeploymentMenu projectId={projectId} deployment={deployment} isCurrent={deployment.id === activeDeploymentId} onChanged={onChanged} />
      </div>
    </div>
  );
}

export function DeploymentListRowSkeleton() {
  return (
    <div aria-hidden className={cn(rowLayout, "h-11")}>
      <span className={COL.status}>
        <Skeleton className="h-5 w-14 rounded-chip" />
      </span>
      <span className={COL.slug}>
        <Skeleton className="h-3 w-28" />
      </span>
      <span className={COL.commit}>
        <Skeleton className="h-3 w-3/5" />
      </span>
      <span className={COL.branch}>
        <Skeleton className="h-3 w-16" />
      </span>
      <span className={COL.author}>
        <Skeleton className="h-3 w-16" />
      </span>
      <span className={cn(COL.duration, "sm:flex sm:justify-end")}>
        <Skeleton className="h-3 w-10" />
      </span>
      <span className={cn(COL.age, "flex justify-end")}>
        <Skeleton className="h-3 w-10" />
      </span>
    </div>
  );
}
