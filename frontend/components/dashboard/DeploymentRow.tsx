import Link from "next/link";
import { GitBranch } from "lucide-react";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import { focusRingInset } from "@/components/ui/styles";
import type { Deployment } from "@/lib/dashboard-types";
import { cn } from "@/lib/utils";
import { firstLine, shortHash } from "./deployment-display";

/** Compact deployment row for the overview: status, commit, branch, age. The whole row is one link; put its menu beside it, over the right padding. */
export function DeploymentRow({
  projectId,
  deployment,
  activeDeploymentId,
}: {
  projectId: string;
  deployment: Deployment;
  activeDeploymentId: string | null;
}) {
  const commit = firstLine(deployment.commitMessage);
  const hash = shortHash(deployment.commitHash);

  return (
    <Link
      href={`/project/${projectId}/deployments/${deployment.id}`}
      className={cn(
        "flex h-11 min-w-0 items-center gap-3 pr-12 pl-3 transition-colors duration-instant hover:bg-surface-hover",
        focusRingInset,
      )}
    >
      <span className="flex w-20 shrink-0">
        <StatusPill status={deployment.status} isCurrent={deployment.id === activeDeploymentId} queuedSince={deployment.queuedAt} />
      </span>
      <span className="min-w-0 flex-1 truncate text-body text-text">{commit ?? <span className="font-mono">{deployment.slug}</span>}</span>
      {hash && <span className="hidden shrink-0 font-mono text-caption text-text-subtle sm:inline">{hash}</span>}
      <span className="hidden w-32 min-w-0 shrink-0 items-center gap-1 text-caption text-text-muted md:flex">
        <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
        <span className="truncate font-mono">{deployment.branch}</span>
      </span>
      <RelativeTime date={deployment.createdAt} className="w-16 shrink-0 text-right text-caption text-text-subtle" />
    </Link>
  );
}

export function DeploymentRowSkeleton() {
  return (
    <div aria-hidden className="flex h-11 items-center gap-3 px-3">
      <Skeleton className="h-5 w-16 rounded-chip" />
      <Skeleton className="h-3 max-w-64 flex-1" />
      <Skeleton className="hidden h-3 w-24 md:block" />
      <Skeleton className="h-3 w-12" />
    </div>
  );
}
