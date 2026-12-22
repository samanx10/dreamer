import type { ReactNode } from "react";
import type { Deployment } from "@/lib/dashboard-types";
import { formatBytes, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { frameworkLabel } from "./deployment-display";

/** A label/value fact in a metadata grid. Values are tabular so numbers line up. */
export function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <dt className="text-caption text-text-subtle">{label}</dt>
      <dd className="min-w-0 text-body text-text tabular">{children}</dd>
    </div>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <span className="text-text-subtle">{children}</span>;

/**
 * What the build produced: framework, output type, build time and artifact size.
 * Flat (no card of its own) so it can sit inside a card or a page section.
 */
export function BuildSummary({
  deployment,
  buildMs,
  className,
}: {
  deployment: Deployment;
  /** Overrides buildDurationMs, e.g. a live elapsed time while building. */
  buildMs?: number | null;
  className?: string;
}) {
  const duration = buildMs ?? deployment.buildDurationMs;
  const framework = frameworkLabel(deployment.framework);
  const isDynamic = deployment.type === "DYNAMIC";

  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4", className)}>
      <Fact label="Framework">{framework ? <span className="block truncate">{framework}</span> : <Muted>Not detected</Muted>}</Fact>
      <Fact label="Output">{deployment.type ? (isDynamic ? "Server (container)" : "Static files") : <Muted>Unknown</Muted>}</Fact>
      <Fact label="Build time">{duration != null ? formatDuration(duration) : <Muted>Not built</Muted>}</Fact>
      {isDynamic ? (
        <Fact label="Image size">
          {deployment.imageSizeBytes != null ? formatBytes(deployment.imageSizeBytes) : <Muted>Not built</Muted>}
        </Fact>
      ) : (
        <Fact label="Files uploaded">
          {deployment.uploadedFileCount != null ? deployment.uploadedFileCount.toLocaleString("en-US") : <Muted>None yet</Muted>}
        </Fact>
      )}
    </dl>
  );
}
