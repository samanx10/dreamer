import { Sparkline } from "@/components/ui/Sparkline";
import { formatCompactNumber, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Requests in the last 24 hours: the total and its hourly shape. Renders nothing when the API has no numbers. */
export function RequestsSparkline({ hours, className }: { hours: number[] | null | undefined; className?: string }) {
  if (!hours) return null;
  const total = hours.reduce((sum, n) => sum + n, 0);
  if (total === 0) return <span className={cn("text-caption text-text-subtle", className)}>No requests in 24h</span>;
  return (
    <span className={cn("flex min-w-0 items-center gap-2 text-caption text-text-muted", className)}>
      <Sparkline values={hours} label={`${pluralize(total, "request")} in the last 24 hours`} className="max-w-24 min-w-0 flex-1" />
      <span aria-hidden className="shrink-0 tabular">
        {formatCompactNumber(total)} in 24h
      </span>
    </span>
  );
}
