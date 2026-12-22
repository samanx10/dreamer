import { GitBranch, Lock } from "lucide-react";
import type { GithubRepoSummary } from "@/lib/dashboard-types";
import { Button } from "@/components/ui/Button";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";

export const REPO_LIST = "divide-y divide-border overflow-hidden";

/** One importable repository: name, private marker, last update and a secondary Import button. */
export function RepoRow({ repo, onSelect }: { repo: GithubRepoSummary; onSelect: (repo: GithubRepoSummary) => void }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors duration-instant hover:bg-surface-hover">
      <div className="flex min-w-0 items-center gap-2">
        <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
        <span className="truncate text-body-strong text-text">{repo.fullName}</span>
        {repo.isPrivate && (
          <Lock width={12} height={12} strokeWidth={1.75} aria-label="Private" className="shrink-0 text-text-subtle" />
        )}
        {repo.updatedAt && <RelativeTime date={repo.updatedAt} prefix="Updated" className="shrink-0 text-caption text-text-subtle" />}
      </div>
      <Button variant="secondary" size="sm" onClick={() => onSelect(repo)} aria-label={`Import ${repo.fullName}`} className="shrink-0">
        Import
      </Button>
    </li>
  );
}

/** Rows shaped like RepoRow while the list loads. */
export function RepoRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <SkeletonGroup label="Loading repositories" className={REPO_LIST}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Skeleton className="size-3.5" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-12" />
          </div>
          <Skeleton className="h-7 w-16" />
        </div>
      ))}
    </SkeletonGroup>
  );
}

export function repoCountLabel(count: number): string {
  return `${count} ${count === 1 ? "repository" : "repositories"}`;
}
