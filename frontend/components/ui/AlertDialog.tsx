"use client";

import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import { useState, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { Input } from "./Input";
import { backdropMotion, dialogMotion } from "./styles";

export interface AlertDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  /** Verb label, e.g. "Delete project". */
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "default";
  /**
   * Runs the action. The dialog stays open with a loading button until it
   * resolves, then closes. If it throws, it stays open (the mutation helper
   * already reported the error as a toast).
   */
  onConfirm: () => Promise<unknown> | void;
  /** Type-to-confirm: the exact text the user must type (e.g. the project slug). */
  confirmText?: string;
  children?: ReactNode;
}

/** Confirmation for consequential actions. No backdrop close; Esc cancels. */
export function AlertDialog({
  open: controlledOpen,
  onOpenChange,
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "danger",
  onConfirm,
  confirmText,
  children,
}: AlertDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [typed, setTyped] = useState("");
  const open = controlledOpen ?? uncontrolledOpen;

  function setOpen(next: boolean) {
    if (pending && !next) return;
    if (!next) setTyped("");
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  const confirmBlocked = confirmText !== undefined && typed !== confirmText;

  async function handleConfirm() {
    if (confirmBlocked) return;
    setPending(true);
    try {
      await onConfirm();
      setPending(false);
      setTyped("");
      setUncontrolledOpen(false);
      onOpenChange?.(false);
    } catch {
      setPending(false);
    }
  }

  return (
    <BaseAlertDialog.Root open={open} onOpenChange={(next) => setOpen(next)}>
      {trigger && <BaseAlertDialog.Trigger render={trigger} />}
      <BaseAlertDialog.Portal>
        <BaseAlertDialog.Backdrop className={cn("fixed inset-0 z-dialog bg-overlay", backdropMotion)} />
        <BaseAlertDialog.Viewport className="fixed inset-0 z-dialog flex items-start justify-center overflow-y-auto p-4 sm:items-center">
          <BaseAlertDialog.Popup
            className={cn(
              "flex w-full max-w-md flex-col gap-4 rounded-dialog border border-border bg-surface-raised p-5 text-text shadow-dialog outline-hidden",
              dialogMotion,
            )}
          >
            <div className="flex flex-col gap-1">
              <BaseAlertDialog.Title className="text-title-sm text-text">{title}</BaseAlertDialog.Title>
              {description && (
                <BaseAlertDialog.Description className="text-body text-text-muted">{description}</BaseAlertDialog.Description>
              )}
            </div>
            {children}
            {confirmText !== undefined && (
              <label className="flex flex-col gap-1.5 text-body text-text-muted">
                <span>
                  Type <span className="font-mono text-text">{confirmText}</span> to confirm.
                </span>
                <Input
                  mono
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleConfirm();
                    }
                  }}
                />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <BaseAlertDialog.Close render={<Button variant="ghost" disabled={pending} />}>{cancelLabel}</BaseAlertDialog.Close>
              <Button
                variant={tone === "danger" ? "danger" : "primary"}
                loading={pending}
                disabled={confirmBlocked}
                disabledReason={confirmBlocked ? `Type ${confirmText} to enable` : undefined}
                onClick={() => void handleConfirm()}
              >
                {confirmLabel}
              </Button>
            </div>
          </BaseAlertDialog.Popup>
        </BaseAlertDialog.Viewport>
      </BaseAlertDialog.Portal>
    </BaseAlertDialog.Root>
  );
}
