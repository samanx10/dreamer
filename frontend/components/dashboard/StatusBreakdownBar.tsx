import { Card } from "@/components/ui/Card";
import type { MetricTotals } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

type StatusKey = keyof Pick<MetricTotals, "status2xx" | "status3xx" | "status4xx" | "status5xx">;

// Colour means state: success, neutral (redirects are neither good nor bad),
// warning, danger. Every segment is also labelled in the legend.
const SEGMENTS: { key: StatusKey; code: string; label: string; swatch: string }[] = [
  { key: "status2xx", code: "2xx", label: "Success", swatch: "bg-success" },
  { key: "status3xx", code: "3xx", label: "Redirect", swatch: "bg-text-subtle" },
  { key: "status4xx", code: "4xx", label: "Client error", swatch: "bg-warning" },
  { key: "status5xx", code: "5xx", label: "Server error", swatch: "bg-danger" },
];

function share(value: number, total: number): string {
  if (total === 0) return "0%";
  const pct = (value / total) * 100;
  if (pct > 0 && pct < 0.1) return "<0.1%";
  return `${pct.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

export function StatusBreakdownBar({ totals }: { totals: MetricTotals }) {
  const total = totals.status2xx + totals.status3xx + totals.status4xx + totals.status5xx;

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-title-sm text-text">Responses</h3>
        <span className="text-caption text-text-subtle tabular">{pluralize(total, "response")}</span>
      </div>

      <div aria-hidden className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-surface-hover">
        {total > 0 &&
          SEGMENTS.map((segment) => {
            const value = totals[segment.key];
            if (value === 0) return null;
            return (
              <div
                key={segment.key}
                className={cn("h-full min-w-0.5", segment.swatch)}
                style={{ width: `${(value / total) * 100}%` }}
              />
            );
          })}
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {SEGMENTS.map((segment) => (
          <div key={segment.key} className="flex min-w-0 flex-col gap-0.5">
            <dt className="flex items-center gap-1.5 text-caption text-text-muted">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", segment.swatch)} />
              <span className="font-mono text-text">{segment.code}</span>
              <span className="truncate">{segment.label}</span>
            </dt>
            <dd className="flex items-baseline gap-1.5 tabular">
              <span className="text-body-strong text-text">{totals[segment.key].toLocaleString("en-US")}</span>
              <span className="text-caption text-text-subtle">{share(totals[segment.key], total)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
