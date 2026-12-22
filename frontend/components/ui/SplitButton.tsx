"use client";

import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button, buttonClasses, type ButtonSize } from "./Button";
import { Menu } from "./Menu";

export interface SplitButtonProps {
  /** "primary" or "secondary"; both segments share it. */
  variant?: "primary" | "secondary";
  size?: ButtonSize;
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  /** Accessible name of the dropdown segment, e.g. "More deployment actions". */
  menuLabel: string;
  /** MenuItem / MenuLinkItem / MenuSeparator elements. */
  menu: ReactNode;
  className?: string;
}

/**
 * A main action with an attached dropdown segment (Cloudscape split button):
 * a 2px gap in the page colour between them, outer corners rounded, inner
 * corners square. The menu is a Base UI Menu, so arrow keys and Esc work.
 */
export function SplitButton({
  variant = "primary",
  size = "md",
  icon,
  loading,
  disabled,
  onClick,
  children,
  menuLabel,
  menu,
  className,
}: SplitButtonProps) {
  return (
    <div role="group" className={cn("inline-flex items-stretch gap-0.5", className)}>
      <Button variant={variant} size={size} icon={icon} loading={loading} disabled={disabled} onClick={onClick} className="rounded-r-none">
        {children}
      </Button>
      <Menu
        align="end"
        trigger={
          <button
            type="button"
            aria-label={menuLabel}
            className={buttonClasses({ variant, size, className: cn("rounded-l-none", size === "sm" ? "px-1.5" : "px-2") })}
          >
            <ChevronDown width={size === "sm" ? 14 : 16} height={size === "sm" ? 14 : 16} strokeWidth={2} aria-hidden />
          </button>
        }
      >
        {menu}
      </Menu>
    </div>
  );
}
