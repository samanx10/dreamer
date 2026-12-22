import { cn } from "@/lib/utils";

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-chip border border-border bg-surface px-1 font-mono text-micro text-text-muted",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/**
 * A shortcut as keys, e.g. ["⌘", "K"] or a sequence ["G", "P"].
 * Screen readers get one readable label ("G then P").
 */
export function Shortcut({
  keys,
  sequence = false,
  className,
}: {
  keys: string[];
  /** Keys pressed one after another (G then P) rather than together. */
  sequence?: boolean;
  className?: string;
}) {
  const label = keys.join(sequence ? " then " : " ");
  return (
    <span className={cn("inline-flex items-center gap-1", className)} aria-label={label} role="img">
      {keys.map((key, i) => (
        <Kbd key={`${key}-${i}`}>{key}</Kbd>
      ))}
    </span>
  );
}
