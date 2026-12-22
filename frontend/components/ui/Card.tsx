import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

const base = "rounded-card border border-border bg-surface shadow-card";

/** A container for one independent object (a project, a deployment block). Never nest cards. */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn(base, className)} {...props} />;
}

export interface CardLinkProps extends Omit<ComponentProps<typeof Link>, "className"> {
  className?: string;
}

/**
 * The whole card is one link (keyboard and Cmd-click work). Secondary actions
 * (a menu, an external link) must be siblings positioned over the card, not
 * children of it: wrap both in a `relative` element.
 */
export function CardLink({ className, ...props }: CardLinkProps) {
  return (
    <Link
      className={cn(
        base,
        "block transition-[border-color,background-color] duration-fast ease-enter hover:border-border-strong",
        focusRing,
        className,
      )}
      {...props}
    />
  );
}
