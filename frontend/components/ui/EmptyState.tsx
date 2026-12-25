import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon: LucideIcon;
  /** Shown instead of the icon tile, e.g. a small still Oppy. */
  art?: ReactNode;
  title: string;
  /** One teaching sentence: what goes here and how to get it. */
  description: ReactNode;
  /** The primary action (a Button or ButtonLink). Keep actions siblings, never nested in links. */
  action?: ReactNode;
  secondaryAction?: ReactNode;
  /** "page" fills a view; "inline" sits inside a list or section. */
  size?: "page" | "inline";
  className?: string;
}

export function EmptyState({ icon: Icon, art, title, description, action, secondaryAction, size = "page", className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        size === "page" ? "gap-4 rounded-card border border-dashed border-border px-6 py-16" : "gap-3 px-4 py-10",
        className,
      )}
    >
      {art ?? (
        <span className="flex size-10 items-center justify-center rounded-card border border-border bg-surface text-text-muted">
          <Icon width={20} height={20} strokeWidth={1.75} aria-hidden />
        </span>
      )}
      <div className="flex max-w-sm flex-col gap-1">
        <h2 className="text-title-sm text-text">{title}</h2>
        <p className="text-lead text-text-muted">{description}</p>
      </div>
      {(action || secondaryAction) && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
