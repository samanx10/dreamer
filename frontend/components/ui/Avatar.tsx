"use client";

import { Avatar as BaseAvatar } from "@base-ui/react/avatar";
import { cn } from "@/lib/utils";

// Neutral ramp only: identity never borrows a status colour.
const FILLS = ["bg-surface-hover", "bg-border", "bg-border-strong"] as const;

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function initials(name: string): string {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export interface AvatarProps {
  /** Name or email; drives initials and the fill. */
  name: string;
  src?: string | null;
  size?: "sm" | "md";
  /** People are circles; projects are squares. */
  shape?: "circle" | "square";
  className?: string;
}

export function Avatar({ name, src, size = "md", shape = "circle", className }: AvatarProps) {
  return (
    <BaseAvatar.Root
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden font-medium text-text",
        shape === "circle" ? "rounded-full" : "rounded-control",
        size === "sm" ? "size-5 text-micro" : "size-7 text-caption",
        FILLS[hash(name) % FILLS.length],
        className,
      )}
    >
      {src && <BaseAvatar.Image src={src} alt="" className="size-full object-cover" />}
      <BaseAvatar.Fallback aria-hidden>{initials(name)}</BaseAvatar.Fallback>
    </BaseAvatar.Root>
  );
}
