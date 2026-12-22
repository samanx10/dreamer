import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface SpinnerProps {
  size?: 14 | 16 | 20;
  /** Announced to screen readers. Omit when the surrounding control already says it is busy. */
  label?: string;
  className?: string;
}

/** Spins at a calm pace; static under reduced motion (the label or context still says it's busy). */
export function Spinner({ size = 16, label, className }: SpinnerProps) {
  return (
    <Loader2
      width={size}
      height={size}
      strokeWidth={1.75}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("shrink-0 animate-spin motion-reduce:animate-none", className)}
    />
  );
}
