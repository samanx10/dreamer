"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Shortcut } from "@/components/ui/Kbd";
import { Tooltip } from "@/components/ui/Tooltip";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

const itemClass = cn(
  "group/nav relative flex h-8 w-full min-w-0 items-center gap-2 rounded-control px-2 text-body text-text-muted",
  "transition-colors duration-instant hover:bg-surface-hover hover:text-text",
  "aria-[current=page]:bg-surface-hover aria-[current=page]:font-medium aria-[current=page]:text-text",
  "collapsed:justify-center collapsed:px-0",
  focusRing,
);

interface NavItemBaseProps {
  icon: LucideIcon;
  label: string;
  /** G-sequence keys shown on hover and in the collapsed tooltip. */
  shortcut?: string[];
  /** True when the desktop sidebar is collapsed (enables the tooltip). */
  collapsed: boolean;
  trailing?: ReactNode;
}

function NavItemInner({ icon: Icon, label, shortcut, trailing }: Omit<NavItemBaseProps, "collapsed">) {
  return (
    <>
      <Icon
        width={16}
        height={16}
        strokeWidth={1.75}
        aria-hidden
        className="shrink-0 text-text-subtle transition-colors duration-instant group-hover/nav:text-text group-aria-[current=page]/nav:text-accent"
      />
      <span className="min-w-0 flex-1 truncate collapsed:sr-only">{label}</span>
      {trailing && <span className="shrink-0 collapsed:hidden">{trailing}</span>}
      {shortcut && (
        <Shortcut
          keys={shortcut}
          sequence
          className="shrink-0 opacity-0 transition-opacity duration-fast group-hover/nav:opacity-100 group-focus-visible/nav:opacity-100 collapsed:hidden"
        />
      )}
    </>
  );
}

export function NavLink({ href, active, collapsed, ...inner }: NavItemBaseProps & { href: string; active: boolean }) {
  return (
    <Tooltip content={inner.label} shortcut={inner.shortcut} shortcutSequence side="right" disabled={!collapsed}>
      <Link href={href} aria-current={active ? "page" : undefined} className={itemClass}>
        <NavItemInner {...inner} />
      </Link>
    </Tooltip>
  );
}

export function NavGroup({ label, children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      {label && (
        <>
          <p className="truncate px-2 pb-1 pt-3 text-caption text-text-subtle collapsed:sr-only">{label}</p>
          <span aria-hidden className="mx-2 my-2 hidden h-px bg-border collapsed:block" />
        </>
      )}
      {children}
    </div>
  );
}
