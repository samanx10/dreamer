import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

export interface BreadcrumbItem {
  /** Stable key (falls back to href or index). */
  key?: string;
  label: ReactNode;
  href?: string;
  /** Mono for slugs and hashes. */
  mono?: boolean;
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  /** Below lg only the last N segments show (05-screen-specs: two). */
  mobileVisible?: number;
  className?: string;
}

/** Linked segments; the last one is the current page. */
export function Breadcrumbs({ items, mobileVisible = 2, className }: BreadcrumbsProps) {
  const firstVisibleOnMobile = Math.max(0, items.length - mobileVisible);
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 items-center gap-1.5 text-body">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          const hiddenOnMobile = index < firstVisibleOnMobile;
          return (
            <li
              key={`${index}:${item.key ?? item.href ?? ""}`}
              className={cn("flex min-w-0 items-center gap-1.5", hiddenOnMobile && "hidden lg:flex", isLast ? "shrink" : "shrink-0")}
            >
              {index > 0 && (
                <span aria-hidden className={cn("text-text-subtle", index === firstVisibleOnMobile && "hidden lg:inline")}>
                  /
                </span>
              )}
              {isLast || !item.href ? (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className={cn("truncate", isLast ? "font-medium text-text" : "text-text-muted", item.mono && "font-mono")}
                >
                  {item.label}
                </span>
              ) : (
                <Link
                  href={item.href}
                  className={cn(
                    "max-w-48 truncate rounded-chip text-text-muted transition-colors duration-instant hover:text-text",
                    item.mono && "font-mono",
                    focusRing,
                  )}
                >
                  {item.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

