"use client";

import Link from "next/link";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";
import { focusRing } from "./styles";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

// Cloudscape-style detailing: 4px corners, 2px outlines on the 3:1 input
// border, semibold labels. Disabled reads from colour, never opacity: it is
// keyed on data-disabled, which Button sets when disabled but not loading.
const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-primary font-bold text-on-primary not-data-disabled:hover:bg-primary-hover data-disabled:bg-surface-hover data-disabled:text-text-subtle",
  secondary:
    "border-2 border-border-input bg-transparent text-text not-data-disabled:hover:border-text-muted not-data-disabled:hover:bg-surface-hover data-disabled:border-border data-disabled:bg-transparent data-disabled:text-text-subtle",
  ghost: "text-text-muted not-data-disabled:hover:bg-surface-hover not-data-disabled:hover:text-text data-disabled:bg-transparent data-disabled:text-text-subtle",
  danger: "bg-danger text-on-accent not-data-disabled:hover:bg-danger/90 data-disabled:bg-surface-hover data-disabled:text-text-subtle",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 gap-1.5 px-3 text-body",
  md: "h-8 gap-1.5 px-4 text-body",
  lg: "h-9 gap-1.5 px-5 text-body",
};

const ICON_SIZE: Record<ButtonSize, number> = { sm: 14, md: 16, lg: 16 };

export function buttonClasses({
  variant = "secondary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return cn(
    "relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-control font-semibold",
    "transition-[background-color,border-color,color,scale] duration-instant ease-enter motion-safe:active:scale-98",
    "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed data-disabled:cursor-not-allowed motion-safe:data-disabled:active:scale-100",
    focusRing,
    SIZES[size],
    VARIANTS[variant],
    className,
  );
}

interface ButtonOwnProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon. */
  icon?: LucideIcon;
  /** Trailing icon (e.g. a chevron or external-link mark). */
  iconRight?: LucideIcon;
}

function ButtonContent({
  icon: Icon,
  iconRight: IconRight,
  size = "md",
  children,
}: ButtonOwnProps & { children?: ReactNode }) {
  const px = ICON_SIZE[size];
  return (
    <>
      {Icon && <Icon width={px} height={px} strokeWidth={1.75} aria-hidden className="shrink-0" />}
      {children}
      {IconRight && <IconRight width={px} height={px} strokeWidth={1.75} aria-hidden className="shrink-0" />}
    </>
  );
}

export interface ButtonProps extends ButtonOwnProps, ComponentProps<"button"> {
  /** Keeps the button's width and shows a spinner in place of the label. */
  loading?: boolean;
  /**
   * Disables the button but keeps it focusable and explains why in a tooltip
   * (H1: every control works or is visibly disabled with a reason).
   */
  disabledReason?: string;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  loading = false,
  disabled,
  disabledReason,
  type = "button",
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  const softDisabled = Boolean(disabled && disabledReason);

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (softDisabled || loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  const button = (
    <button
      type={type}
      disabled={softDisabled ? undefined : disabled || loading}
      aria-disabled={softDisabled || undefined}
      aria-busy={loading || undefined}
      data-disabled={((disabled && !loading) || softDisabled) || undefined}
      className={buttonClasses({ variant, size, className })}
      onClick={handleClick}
      {...props}
    >
      <span className={cn("contents", loading && "invisible")}>
        <ButtonContent icon={icon} iconRight={iconRight} size={size}>
          {children}
        </ButtonContent>
      </span>
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner size={ICON_SIZE[size] as 14 | 16} />
        </span>
      )}
    </button>
  );

  return softDisabled ? <Tooltip content={disabledReason}>{button}</Tooltip> : button;
}

export interface ButtonLinkProps extends ButtonOwnProps, Omit<ComponentProps<"a">, "href"> {
  href: string;
  /** Opens in a new tab as a plain <a> (docs, live sites). */
  external?: boolean;
  prefetch?: boolean;
}

/** A link styled as a button. Never nest a <button> inside a link: use this instead. */
export function ButtonLink({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  external = false,
  prefetch,
  className,
  children,
  href,
  ...props
}: ButtonLinkProps) {
  const classes = buttonClasses({ variant, size, className });
  const content = (
    <ButtonContent icon={icon} iconRight={iconRight} size={size}>
      {children}
    </ButtonContent>
  );

  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={classes} {...props}>
        {content}
      </a>
    );
  }

  return (
    <Link href={href} prefetch={prefetch} className={classes} {...props}>
      {content}
    </Link>
  );
}
