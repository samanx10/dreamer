"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

/**
 * An applied filter as a removable token (Cloudscape token): 2px accent
 * outline on accent-subtle, the label, then an attached × segment with its
 * own divider.
 */
export function FilterChip({
  label,
  value,
  onRemove,
  className,
}: {
  /** What is filtered, e.g. "Branch". */
  label: string;
  value: ReactNode;
  onRemove: () => void;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-7 max-w-full items-stretch rounded-control border-2 border-accent bg-accent-subtle text-body text-text",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-1 px-2">
        <span className="shrink-0 text-text-muted">{label}:</span>
        <span className="truncate font-semibold">{value}</span>
      </span>
      <button
        type="button"
        aria-label={`Remove ${label.toLowerCase()} filter`}
        onClick={onRemove}
        className={cn(
          "flex shrink-0 items-center rounded-r-[2px] border-l-2 border-accent px-1.5 text-accent transition-colors duration-instant hover:bg-accent-subtle",
          focusRing,
        )}
      >
        <X width={14} height={14} strokeWidth={2} aria-hidden />
      </button>
    </span>
  );
}
