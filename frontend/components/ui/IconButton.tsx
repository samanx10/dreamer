"use client";

import type { ComponentProps, MouseEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";
import { focusRing } from "./styles";

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children"> {
  icon: LucideIcon;
  /** Required: becomes aria-label and the tooltip text. */
  label: string;
  /** Keys shown in the tooltip, e.g. ["G", "P"]. */
  shortcut?: string[];
  shortcutSequence?: boolean;
  /**
   * "ghost" for toolbars and rows; "outline" is the standalone bordered
   * square (refresh, settings); "secondary" is kept as an alias of outline.
   */
  variant?: "ghost" | "outline" | "secondary";
  size?: "sm" | "md";
  loading?: boolean;
  /** Keeps the button focusable and explains why it's disabled in the tooltip. */
  disabledReason?: string;
  tooltipSide?: "top" | "right" | "bottom" | "left";
  /** Turn off when the label is visible next to the button. */
  showTooltip?: boolean;
}

const SIZES = { sm: "size-7", md: "size-8" } as const;

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  shortcutSequence,
  variant = "ghost",
  size = "md",
  loading = false,
  disabled,
  disabledReason,
  tooltipSide = "top",
  showTooltip = true,
  type = "button",
  className,
  onClick,
  ...props
}: IconButtonProps) {
  const softDisabled = Boolean(disabled && disabledReason);

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (softDisabled || loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  return (
    <Tooltip
      content={softDisabled ? disabledReason : label}
      shortcut={softDisabled ? undefined : shortcut}
      shortcutSequence={shortcutSequence}
      side={tooltipSide}
      disabled={!showTooltip}
    >
      <button
        type={type}
        aria-label={label}
        disabled={softDisabled ? undefined : disabled || loading}
        aria-disabled={softDisabled || undefined}
        aria-busy={loading || undefined}
        data-disabled={((disabled && !loading) || softDisabled) || undefined}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-control transition-[background-color,border-color,color,scale] duration-instant ease-enter motion-safe:active:scale-95",
          "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed data-disabled:cursor-not-allowed data-disabled:text-text-subtle",
          "data-popup-open:bg-surface-hover data-popup-open:text-text",
          variant === "ghost"
            ? "text-text-muted not-data-disabled:hover:bg-surface-hover not-data-disabled:hover:text-text"
            : "border-2 border-border-input bg-transparent text-text not-data-disabled:hover:border-text-muted not-data-disabled:hover:bg-surface-hover data-disabled:border-border data-popup-open:border-text-muted",
          focusRing,
          SIZES[size],
          className,
        )}
        onClick={handleClick}
        {...props}
      >
        {loading ? <Spinner size={size === "sm" ? 14 : 16} /> : <Icon width={16} height={16} strokeWidth={1.75} aria-hidden />}
      </button>
    </Tooltip>
  );
}
