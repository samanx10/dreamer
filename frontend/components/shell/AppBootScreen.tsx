import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";

/** Shown while the session is restored: the shell's shape, so nothing jumps when it mounts. */
export function AppBootScreen() {
  return (
    <SkeletonGroup label="Loading Dreamer" className="flex min-h-dvh bg-bg">
      <div
        data-desktop-sidebar
        className="hidden h-dvh w-60 shrink-0 flex-col gap-3 border-r border-border bg-surface p-3 lg:flex collapsed:w-14"
      >
        <Skeleton className="h-6 w-24 collapsed:w-8" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-4 w-32 collapsed:w-8" />
        <Skeleton className="h-4 w-28 collapsed:w-8" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 items-center gap-3 border-b border-border px-4 md:px-6">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="ml-auto h-8 w-32 sm:w-56" />
        </div>
        <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-6 md:px-6">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
      </div>
    </SkeletonGroup>
  );
}
