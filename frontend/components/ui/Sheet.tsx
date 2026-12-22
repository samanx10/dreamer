"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { IconButton } from "./IconButton";
import { backdropMotion } from "./styles";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Read by screen readers; shown in the header unless hideTitle. */
  title: string;
  hideTitle?: boolean;
  side?: "left" | "right";
  children: ReactNode;
  className?: string;
}

/** A side sheet (Base UI Dialog). Used for the mobile nav. */
export function Sheet({ open, onOpenChange, title, hideTitle = false, side = "left", children, className }: SheetProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={cn("fixed inset-0 z-sheet bg-overlay", backdropMotion)} />
        <BaseDialog.Popup
          className={cn(
            "fixed inset-y-0 z-sheet flex w-72 max-w-full flex-col bg-surface text-text shadow-dialog outline-hidden",
            "transition-[translate,opacity] duration-base ease-enter data-ending-style:duration-base-out data-ending-style:ease-exit motion-reduce:duration-instant",
            side === "left"
              ? "left-0 border-r border-border motion-safe:data-starting-style:-translate-x-full motion-safe:data-ending-style:-translate-x-full"
              : "right-0 border-l border-border motion-safe:data-starting-style:translate-x-full motion-safe:data-ending-style:translate-x-full",
            "motion-reduce:data-starting-style:opacity-0 motion-reduce:data-ending-style:opacity-0",
            className,
          )}
        >
          <div className={cn("flex h-12 shrink-0 items-center justify-between gap-2 px-3", hideTitle && "absolute right-0 top-0 z-1")}>
            <BaseDialog.Title className={cn("text-body-strong", hideTitle && "sr-only")}>{title}</BaseDialog.Title>
            <BaseDialog.Close render={<IconButton icon={X} label="Close menu" size="sm" />} />
          </div>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
