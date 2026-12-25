"use client";

import { CheckCircle2, Info, RotateCw, TriangleAlert, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { describeApiError, getErrorRequestId } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { CopyButton } from "./CopyButton";

export type CalloutTone = "info" | "success" | "warning" | "danger";

const TONES: Record<CalloutTone, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: "border-border bg-surface", icon: "text-accent", Icon: Info },
  success: { box: "border-success/30 bg-success-subtle", icon: "text-success", Icon: CheckCircle2 },
  warning: { box: "border-warning/30 bg-warning-subtle", icon: "text-warning", Icon: TriangleAlert },
  danger: { box: "border-danger/30 bg-danger-subtle", icon: "text-danger", Icon: XCircle },
};

export interface CalloutProps {
  tone?: CalloutTone;
  title: ReactNode;
  children?: ReactNode;
  /** Shows a Retry button (read failures). */
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
  /** API request ID, shown in mono with a copy button. */
  requestId?: string;
  /** Extra action(s) next to Retry. */
  action?: ReactNode;
  /** A small still Oppy at the right edge, hidden on phones. */
  art?: ReactNode;
  className?: string;
}

/** Page-level message. Read errors use tone "danger" with onRetry; mutations use toasts instead. */
export function Callout({
  tone = "info",
  title,
  children,
  onRetry,
  retryLabel = "Retry",
  retrying,
  requestId,
  action,
  art,
  className,
}: CalloutProps) {
  const { box, icon, Icon } = TONES[tone];
  const hasActions = Boolean(onRetry || action);

  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-card border p-3 text-body", box, className)}
    >
      <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className={cn("mt-0.5 shrink-0", icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-body-strong text-text">{title}</p>
        {children && <div className="text-text-muted">{children}</div>}
        {requestId && (
          <p className="flex items-center gap-1 text-caption text-text-subtle">
            Request ID <span className="truncate font-mono text-text-muted">{requestId}</span>
            <CopyButton value={requestId} label="Copy request ID" />
          </p>
        )}
        {hasActions && (
          <div className="mt-2 flex flex-wrap gap-2">
            {onRetry && (
              <Button size="sm" icon={RotateCw} loading={retrying} onClick={onRetry}>
                {retryLabel}
              </Button>
            )}
            {action}
          </div>
        )}
      </div>
      {art && <div className="shrink-0 max-sm:hidden">{art}</div>}
    </div>
  );
}

/** Read-failure Callout straight from a caught error: message, request ID and Retry. */
export function ErrorCallout({
  error,
  title,
  fallback = "The request failed. Check your connection and try again.",
  onRetry,
  retrying,
  className,
}: {
  error: unknown;
  title: ReactNode;
  fallback?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <Callout
      tone="danger"
      title={title}
      requestId={getErrorRequestId(error)}
      onRetry={onRetry}
      retrying={retrying}
      className={className}
    >
      {describeApiError(error, fallback)}
    </Callout>
  );
}
