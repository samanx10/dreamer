import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-hover text-text-muted",
  accent: "bg-accent-subtle text-accent",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
};

export interface BadgeProps {
  tone?: BadgeTone;
  /** Mono for hashes, environments, keys. */
  mono?: boolean;
  /** Outlined neutral, for low-emphasis labels like "This device". */
  outline?: boolean;
  className?: string;
  children: ReactNode;
}

export function Badge({ tone = "neutral", mono = false, outline = false, className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-chip px-1.5 text-caption font-medium tabular",
        outline ? "border border-border text-text-muted" : TONES[tone],
        mono && "font-mono",
        className,
      )}
    >
      {children}
    </span>
  );
}
