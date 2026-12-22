import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

interface MetricChangeBadgeProps {
  /** Percent change vs. the previous period, or null when there's no baseline to compare against. */
  value: number | null;
  /**
   * Most metrics: up is good. Set for metrics where up is bad (error rate,
   * response time), so an increase reads as a regression.
   */
  invert?: boolean;
  /**
   * Volume metrics (requests, visits, bytes): more or less traffic is neither
   * good nor bad, so the change keeps its arrow but no status colour.
   */
  neutral?: boolean;
  /** "previous 24 hours", shown after the change. */
  periodLabel: string;
  className?: string;
}

function formatPercent(value: number): string {
  const abs = Math.abs(value);
  return `${abs.toLocaleString("en-US", { maximumFractionDigits: abs >= 100 ? 0 : 1 })}%`;
}

/**
 * "+12.4% vs previous 24 hours". Direction is carried by the arrow and the
 * sign, and whether it's good or bad by the status colour plus a screen
 * reader word, so colour is never the only signal.
 */
export function MetricChangeBadge({ value, invert = false, neutral = false, periodLabel, className }: MetricChangeBadgeProps) {
  if (value === null) {
    return <span className={cn("text-caption text-text-subtle", className)}>No data for the {periodLabel}</span>;
  }

  const flat = Math.abs(value) < 0.05;
  const up = value > 0;
  const good = invert ? !up : up;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1 text-caption tabular", className)}>
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-medium",
          flat || neutral ? "text-text-muted" : good ? "text-success" : "text-danger",
        )}
      >
        <Icon width={14} height={14} strokeWidth={1.75} aria-hidden />
        {flat ? "No change" : `${up ? "+" : "−"}${formatPercent(value)}`}
        {!flat && !neutral && <span className="sr-only">{good ? " (better)" : " (worse)"}</span>}
      </span>
      <span className="text-text-subtle">vs {periodLabel}</span>
    </span>
  );
}
