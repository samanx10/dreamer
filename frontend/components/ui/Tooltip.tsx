"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Shortcut } from "./Kbd";
import { popupMotion } from "./styles";

/** 400ms before the first tooltip, then instant between neighbours (DESIGN_SYSTEM §9). */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <BaseTooltip.Provider delay={400} closeDelay={0} timeout={400}>
      {children}
    </BaseTooltip.Provider>
  );
}

export interface TooltipProps {
  content: ReactNode;
  /** Shown as keys after the label, e.g. ["G", "P"]. */
  shortcut?: string[];
  shortcutSequence?: boolean;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /** Must forward its props and ref to a focusable element. */
  children: ReactElement;
  /** Skips the tooltip (e.g. the label is already visible). */
  disabled?: boolean;
  className?: string;
}

export function Tooltip({
  content,
  shortcut,
  shortcutSequence,
  side = "top",
  align = "center",
  children,
  disabled,
  className,
}: TooltipProps) {
  if (disabled) return children;
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} align={align} sideOffset={6} className="z-tooltip">
          <BaseTooltip.Popup
            className={cn(
              "flex max-w-xs items-center gap-2 rounded-control border border-border bg-surface-raised px-2 py-1 text-caption text-text shadow-popover",
              popupMotion,
              className,
            )}
          >
            <span>{content}</span>
            {shortcut && <Shortcut keys={shortcut} sequence={shortcutSequence} />}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}
