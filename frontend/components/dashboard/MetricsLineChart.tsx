"use client";

import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { MetricsSeriesPoint } from "@/lib/dashboard-types";
import { cn } from "@/lib/utils";
import { focusRing } from "@/components/ui/styles";

export type MetricKey = "requests" | "visits" | "avgResponseTimeMs" | "errors";
/** Chart colours come from tokens: the accent for traffic, danger for errors. */
export type ChartTone = "accent" | "danger";

const TONE_CLASS: Record<ChartTone, string> = {
  accent: "text-accent",
  danger: "text-danger",
};

interface MetricsLineChartProps {
  series: MetricsSeriesPoint[];
  metricKey: MetricKey;
  /** "Requests", used in the accessible name. */
  label: string;
  tone: ChartTone;
  /** Compact form for the y axis ("1.2K", "120 ms"). */
  formatAxisValue: (value: number) => string;
  /** Exact form for the hover readout ("1,204", "118 ms"). */
  formatValue: (value: number) => string;
  /** Short form for the x axis ("14:00", "Dec 21"). */
  formatAxisTime: (iso: string) => string;
  /** Full form for the hover readout. */
  formatTime: (iso: string) => string;
}

export function metricValue(point: MetricsSeriesPoint, key: MetricKey): number {
  if (key === "errors") return point.status4xx + point.status5xx;
  if (key === "visits") return point.visits ?? point.visitors ?? 0;
  return point[key];
}

/** Headroom above the peak, so the line never presses against the top edge. */
const HEADROOM = 1.2;

/** Rounds 1.2 x the peak up to the next of 1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten (at least 1). */
function niceCeiling(max: number): number {
  const target = Math.max(1, max * HEADROOM);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (step * magnitude >= target - 1e-9) return step * magnitude;
  }
  return 10 * magnitude;
}

/**
 * Hand-rolled SVG line chart (a chart library arrives in P4). The SVG
 * stretches to the box (preserveAspectRatio="none") and every stroke uses
 * vector-effect: non-scaling-stroke, so lines stay 1.5px at any width.
 * Labels, the hover dot and the readout are HTML on top, so they never
 * distort either. Pointer and arrow keys both move the readout.
 */
export function MetricsLineChart({
  series,
  metricKey,
  label,
  tone,
  formatAxisValue,
  formatValue,
  formatAxisTime,
  formatTime,
}: MetricsLineChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const fillId = `chart-fill-${useId().replace(/:/g, "")}`;

  const { points, ceiling, line, area, peak } = useMemo(() => {
    const values = series.map((point) => metricValue(point, metricKey));
    const max = Math.max(0, ...values);
    const top = niceCeiling(max);
    const pts = values.map((value, i) => ({
      x: series.length === 1 ? 50 : (i / (series.length - 1)) * 100,
      y: 100 - (value / top) * 100,
      value,
    }));
    const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
    const fill = pts.length > 1 ? `${path} L${pts[pts.length - 1].x.toFixed(2)} 100 L${pts[0].x.toFixed(2)} 100 Z` : "";
    return { points: pts, ceiling: top, line: path, area: fill, peak: max };
  }, [series, metricKey]);

  if (series.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center text-body text-text-subtle">
        No data points in this range.
      </div>
    );
  }

  const count = points.length;
  const hovered = active !== null ? points[active] : null;
  const hoveredPoint = active !== null ? series[active] : null;

  function indexFromPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
    return Math.min(count - 1, Math.max(0, Math.round(fraction * (count - 1))));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = active ?? -1;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = Math.min(count - 1, current + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, current === -1 ? count - 1 : current - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else if (event.key === "Escape") next = null;
    else return;
    event.preventDefault();
    setActive(next);
  }

  const middle = Math.floor((count - 1) / 2);
  const xLabels = count >= 3 ? [0, middle, count - 1] : count === 2 ? [0, 1] : [0];

  // Keep the readout inside the plot near the edges.
  const readoutAlign = hovered ? (hovered.x < 15 ? "start" : hovered.x > 85 ? "end" : "center") : "center";

  return (
    <div className={cn("flex flex-col gap-2", TONE_CLASS[tone])}>
      <div className="flex gap-3">
        <div aria-hidden className="relative h-56 w-10 shrink-0 text-right text-micro text-text-subtle tabular">
          <span className="absolute right-0 top-0 -translate-y-1/2">{formatAxisValue(ceiling)}</span>
          <span className="absolute right-0 top-1/2 -translate-y-1/2">{formatAxisValue(ceiling / 2)}</span>
          <span className="absolute bottom-0 right-0 translate-y-1/2">{formatAxisValue(0)}</span>
        </div>

        <div
          tabIndex={0}
          role="group"
          aria-label={`${label} chart, peak ${formatValue(peak)}. Use the arrow keys to read each point.`}
          onPointerMove={(event) => setActive(indexFromPointer(event))}
          onPointerLeave={() => setActive(null)}
          onKeyDown={handleKeyDown}
          onBlur={() => setActive(null)}
          className={cn("relative h-56 min-w-0 flex-1 cursor-crosshair touch-none rounded-chip", focusRing)}
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
            className="absolute inset-0 size-full overflow-visible"
          >
            <g className="text-border">
              {[0, 50, 100].map((y) => (
                <line
                  key={y}
                  x1={0}
                  x2={100}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
            <defs>
              {/* The line's colour fading to transparent toward the baseline. */}
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity={0.18} />
                <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
            </defs>
            {area && <path d={area} fill={`url(#${fillId})`} />}
            <path
              d={line}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {count === 1 && (
            <span
              aria-hidden
              className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current"
              style={{ left: `${points[0].x}%`, top: `${points[0].y}%` }}
            />
          )}

          {hovered && hoveredPoint && (
            <>
              <span aria-hidden className="absolute inset-y-0 w-px bg-border-strong" style={{ left: `${hovered.x}%` }} />
              <span
                aria-hidden
                className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-surface"
                style={{ left: `${hovered.x}%`, top: `${hovered.y}%` }}
              />
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  "pointer-events-none absolute top-2 z-10 flex flex-col whitespace-nowrap rounded-control border border-border bg-surface-raised px-2 py-1 shadow-popover",
                  readoutAlign === "start" && "translate-x-2",
                  readoutAlign === "center" && "-translate-x-1/2",
                  readoutAlign === "end" && "-translate-x-full -ml-2",
                )}
                style={{ left: `${hovered.x}%` }}
              >
                <span className="text-caption text-text-muted">{formatTime(hoveredPoint.timestamp)}</span>
                <span className="text-body-strong text-text tabular">{formatValue(hovered.value)}</span>
              </div>
            </>
          )}
        </div>
      </div>

      <div aria-hidden className="flex gap-3">
        <span className="w-10 shrink-0" />
        <div className="flex min-w-0 flex-1 justify-between text-micro text-text-subtle tabular">
          {xLabels.map((index) => (
            <span key={index}>{formatAxisTime(series[index].timestamp)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
