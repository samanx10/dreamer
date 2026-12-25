import type { ChartLine } from "@/lib/metrics-view";
import { cn } from "@/lib/utils";

/** Plot plus time axis. The table view and the placeholder use it too, so nothing jumps. */
export const CHART_HEIGHT = 208;

const KEY_CLASS: Record<ChartLine["tone"], string> = {
  accent: "bg-accent",
  danger: "bg-danger",
  ink: "bg-text-muted",
  previous: "bg-text-subtle",
};

/** The short stroke that stands for a line in legends and readouts. */
export function LineKey({ tone }: { tone: ChartLine["tone"] }) {
  const stroke = cn("h-0.5", KEY_CLASS[tone]);
  return (
    <span aria-hidden className="flex w-4 shrink-0 gap-1">
      {tone === "previous" ? (
        <>
          <span className={cn(stroke, "w-1.5")} />
          <span className={cn(stroke, "w-1.5")} />
        </>
      ) : (
        <span className={cn(stroke, "w-4")} />
      )}
    </span>
  );
}
