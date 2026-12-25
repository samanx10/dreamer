import { cn } from "@/lib/utils";

/** A decorative trend line. Put the number it stands for next to it, or pass a label. */
export function Sparkline({ values, label, className }: { values: number[]; label: string; className?: string }) {
  const max = Math.max(1, ...values);
  const path = values
    .map((value, i) => `${i === 0 ? "M" : "L"}${((i / Math.max(1, values.length - 1)) * 100).toFixed(2)} ${(22 - (value / max) * 20).toFixed(2)}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={label} className={cn("block h-6 w-full text-accent", className)}>
      <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
