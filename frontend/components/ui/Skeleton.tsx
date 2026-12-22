import { cn } from "@/lib/utils";

/**
 * Shape it like the content it replaces (same height and width) so nothing
 * shifts when data arrives. Static under reduced motion.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-surface-hover motion-reduce:animate-none", className)} />;
}

/** Wraps a loading region so screen readers hear one "Loading" instead of nothing. */
export function SkeletonGroup({ label = "Loading", className, children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
