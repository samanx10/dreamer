import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Right-aligned actions; at most one primary button per view. */
  actions?: ReactNode;
  /** A row under the title for small facts (URL, branch, counts). */
  meta?: ReactNode;
  /**
   * 1 for top-level pages. Project sections use 2, because the project
   * header above them already holds the page's H1 (the project name).
   */
  level?: 1 | 2;
  className?: string;
}

export function PageHeader({ title, description, actions, meta, level = 1, className }: PageHeaderProps) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header className={cn("flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <Heading className={cn("truncate text-text", level === 1 ? "text-title" : "text-title-sm")}>{title}</Heading>
        {description && <p className="max-w-2xl text-body text-text-muted">{description}</p>}
        {meta && <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-text-subtle">{meta}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
