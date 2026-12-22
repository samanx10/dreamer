"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { IconButton } from "./IconButton";
import { backdropMotion, dialogMotion } from "./styles";

export const DialogClose = BaseDialog.Close;

const WIDTHS = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-xl" } as const;

export interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Element that opens the dialog; focus returns to it on close. */
  trigger?: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons, right-aligned under the body. */
  footer?: ReactNode;
  size?: keyof typeof WIDTHS;
  children?: ReactNode;
  className?: string;
}

/** Modal dialog: focus trap, Esc and backdrop close, focus returns to the trigger. */
export function Dialog({ open, onOpenChange, trigger, title, description, footer, size = "md", children, className }: DialogProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}>
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={cn("fixed inset-0 z-dialog bg-overlay", backdropMotion)} />
        <BaseDialog.Viewport className="fixed inset-0 z-dialog flex items-start justify-center overflow-y-auto p-4 sm:items-center">
          <BaseDialog.Popup
            className={cn(
              "relative flex w-full flex-col rounded-dialog border border-border bg-surface-raised text-text shadow-dialog outline-hidden",
              dialogMotion,
              WIDTHS[size],
              className,
            )}
          >
            <div className="flex items-start justify-between gap-4 px-5 pt-5">
              <div className="flex min-w-0 flex-col gap-1">
                <BaseDialog.Title className="text-title-sm text-text">{title}</BaseDialog.Title>
                {description && (
                  <BaseDialog.Description className="text-body text-text-muted">{description}</BaseDialog.Description>
                )}
              </div>
              <BaseDialog.Close render={<IconButton icon={X} label="Close" size="sm" className="-mr-1 -mt-1" />} />
            </div>
            {children && <div className="px-5 pt-4">{children}</div>}
            {footer ? <div className="flex flex-wrap justify-end gap-2 px-5 pb-5 pt-5">{footer}</div> : <div className="pb-5" />}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
