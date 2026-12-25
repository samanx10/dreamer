"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { popupMotion, popupSurface } from "./styles";

export interface PopoverProps {
  trigger: ReactElement;
  /** Optional heading; becomes the popup's accessible name. */
  title?: ReactNode;
  /** Accessible name when the heading is part of the content instead. */
  "aria-label"?: string;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export function Popover({ trigger, title, children, side = "bottom", align = "center", open, onOpenChange, className, ...aria }: PopoverProps) {
  return (
    <BasePopover.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}>
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner side={side} align={align} sideOffset={6} className="z-popover">
          <BasePopover.Popup aria-label={aria["aria-label"]} className={cn(popupSurface, popupMotion, "w-72 max-w-(--available-width) p-3 outline-hidden", className)}>
            {title && <BasePopover.Title className="mb-1 text-body-strong text-text">{title}</BasePopover.Title>}
            <div className="text-body text-text-muted">{children}</div>
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
