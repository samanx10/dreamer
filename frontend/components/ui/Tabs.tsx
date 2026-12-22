"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { focusRing, focusRingInset } from "./styles";

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  /** Small count after the label (tabular). */
  count?: number;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  items: TabItem<T>[];
  /** "underline" for in-page sections, "segmented" for filters (All / Deployed, ranges). */
  variant?: "underline" | "segmented";
  "aria-label": string;
  className?: string;
  /** Optional panels; when omitted, Tabs acts as a filter control for content rendered elsewhere. */
  children?: ReactNode;
}

/** Base UI Tabs with an indicator that slides between tabs. */
export function Tabs<T extends string>({
  value,
  onValueChange,
  items,
  variant = "underline",
  className,
  children,
  ...aria
}: TabsProps<T>) {
  const segmented = variant === "segmented";
  return (
    <BaseTabs.Root value={value} onValueChange={(next) => onValueChange(next as T)} className={className}>
      <BaseTabs.List
        aria-label={aria["aria-label"]}
        className={cn(
          "relative z-0 flex items-center",
          segmented
            ? "inline-flex h-8 gap-0.5 rounded-control border-2 border-input bg-surface p-0.5"
            : "gap-1 overflow-x-auto border-b border-border",
        )}
      >
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            className={cn(
              "inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap text-body font-medium text-text-muted transition-colors duration-instant hover:text-text data-active:text-text data-disabled:cursor-not-allowed data-disabled:opacity-50",
              segmented ? cn("h-full rounded-chip px-2.5", focusRing) : cn("h-9 px-2", focusRingInset),
            )}
          >
            {item.label}
            {item.count !== undefined && <span className="text-caption text-text-subtle tabular">{item.count}</span>}
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator
          className={cn(
            "absolute left-0 -z-1 w-(--active-tab-width) translate-x-(--active-tab-left) transition-[translate,width] duration-base ease-enter motion-reduce:transition-none",
            segmented
              ? "top-(--active-tab-top) h-(--active-tab-height) rounded-chip bg-surface-hover shadow-card"
              : "-bottom-px h-0.5 bg-accent",
          )}
        />
      </BaseTabs.List>
      {children}
    </BaseTabs.Root>
  );
}

export function TabsPanel({ value, className, children }: { value: string; className?: string; children: ReactNode }) {
  return (
    <BaseTabs.Panel value={value} className={cn("outline-hidden", className)}>
      {children}
    </BaseTabs.Panel>
  );
}

export interface TabNavItem {
  href: string;
  label: string;
  active: boolean;
}

/**
 * Link-based tabs (route sections, e.g. project sections on mobile). Real
 * links, so Cmd-click and middle-click work; aria-current marks the page.
 */
export function TabNav({ items, className, ...aria }: { items: TabNavItem[]; "aria-label": string; className?: string }) {
  return (
    <nav aria-label={aria["aria-label"]} className={cn("overflow-x-auto border-b border-border", className)}>
      <ul className="flex items-center gap-1">
        {items.map((item) => (
          <li key={item.href} className="shrink-0">
            <Link
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "relative inline-flex h-9 items-center whitespace-nowrap px-2 text-body font-medium text-text-muted transition-colors duration-instant hover:text-text aria-[current=page]:text-text",
                "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-transparent aria-[current=page]:after:bg-accent",
                focusRingInset,
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
