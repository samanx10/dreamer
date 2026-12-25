import { cn } from "@/lib/utils";
import { MetricChangeBadge } from "./MetricChangeBadge";

interface MetricStatCardProps {
  label: string;
  value: string;
  /** Small unit after the number ("ms", "%"). */
  unit?: string;
  /** Exact value for the hover title when `value` is compact ("12.4K"). */
  exact?: string;
  change: number | null;
  invert?: boolean;
  /** Volume metric: the change is shown without good/bad colour. */
  neutral?: boolean;
  periodLabel: string;
  /** Takes the place of the change, when a percentage would mislead. */
  note?: string;
  className?: string;
}

/**
 * One headline number in the metrics strip. A cell, not a card: the strip
 * is the card and its background shows through the gaps as hairlines. Render inside a <dl>.
 */
export function MetricStatCard({ label, value, unit, exact, change, invert, neutral, periodLabel, note, className }: MetricStatCardProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1 bg-surface p-4", className)}>
      <dt className="text-caption text-text-muted">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="text-display text-text tabular" title={exact}>
          {value}
          {unit && <span className="ml-0.5 text-lead text-text-muted">{unit}</span>}
        </span>
        {note ? (
          <span className="text-caption text-text-subtle">{note}</span>
        ) : (
          <MetricChangeBadge value={change} invert={invert} neutral={neutral} periodLabel={periodLabel} />
        )}
      </dd>
    </div>
  );
}
