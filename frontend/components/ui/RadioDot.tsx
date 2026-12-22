import { cn } from "@/lib/utils";

/**
 * The visual part of a radio: a 2px ring, filled with an accent dot when
 * checked. Purely decorative; put role="radio" and aria-checked on the row
 * that owns it (see the root directory picker).
 */
export function RadioDot({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-instant",
        checked ? "border-accent" : "border-border-input",
        className,
      )}
    >
      {checked && <span className="size-2 rounded-full bg-accent" />}
    </span>
  );
}
