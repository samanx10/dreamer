import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Connected segments (Cloudscape button group): one shared 2px outline with
 * 1px dividers. Children are ghost IconButtons or anchors; their own corners
 * are squared so the group reads as one control.
 */
export function ButtonGroup({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "inline-flex items-stretch rounded-control border-2 border-border-input bg-surface",
        "divide-x divide-border-input *:rounded-none",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A 1px vertical rule between toolbar groups (e.g. before a refresh or settings button). */
export function ToolbarDivider({ className }: { className?: string }) {
  return <span aria-hidden className={cn("mx-1 h-5 w-px shrink-0 self-center bg-border", className)} />;
}
