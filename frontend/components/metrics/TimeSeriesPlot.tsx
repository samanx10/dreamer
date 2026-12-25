"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { focusRing } from "@/components/ui/styles";
import type { MetricsRange } from "@/lib/dashboard-types";
import { formatCompactNumber } from "@/lib/format";
import { formatAxisTime, formatPointSpan, formatUnit, type ChartLine, type ChartSpec } from "@/lib/metrics-view";
import { useResolvedTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { CHART_HEIGHT, LineKey } from "./chart-parts";

const STROKE: Record<ChartLine["tone"], string> = {
  accent: "--accent",
  danger: "--danger",
  ink: "--text-muted",
  previous: "--text-subtle",
};
const FILL: Partial<Record<ChartLine["tone"], string>> = { accent: "--accent-subtle", danger: "--danger-subtle" };

const DAY = 86_400;
const TIME_STEPS = [300, 600, 900, 1800, 3600, 7200, 10_800, 14_400, 21_600, 43_200];
const DAY_STEPS = [DAY, 2 * DAY, 5 * DAY, 7 * DAY, 14 * DAY];
const DECIMAL_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((power) => [1, 2, 5].map((step) => step * 10 ** power));
const BYTE_STEPS = [0, 1, 2, 3, 4].flatMap((power) => [1, 2, 5, 10, 20, 50, 100, 200, 500].map((step) => step * 1024 ** power));

/** Values with nothing on either side have no line segment, so they get a dot. */
function isolatedPoints(values: ArrayLike<number | null | undefined>): number[] {
  const alone: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] != null && values[i - 1] == null && values[i + 1] == null) alone.push(i);
  }
  return alone;
}

/**
 * The last point is still filling up, so its count is low without anything
 * being wrong. The line stops one point short of it and a dashed stretch goes
 * the rest of the way. The period before is complete.
 */
function strokesOf(line: ChartLine): { line: ChartLine; values: (number | null)[]; dash?: number[] }[] {
  const last = line.values.length - 1;
  if (line.tone === "previous") return [{ line, values: line.values, dash: [4, 4] }];
  return [
    { line, values: line.values.map((v, i) => (i === last ? null : v)) },
    { line, values: line.values.map((v, i) => (i >= last - 1 ? v : null)), dash: [2, 4] },
  ];
}

/**
 * One time series plot on uPlot (canvas, 22 KB gzipped, no dependencies;
 * loaded only when a chart is on screen). uPlot draws the lines, axes and the
 * crosshair the four charts share; the readout is ours, so it uses the same
 * tokens as the rest of the app and can be read by a screen reader.
 */
export default function TimeSeriesPlot({ spec, times, range }: { spec: ChartSpec; times: number[]; range: MetricsRange }) {
  const theme = useResolvedTheme();
  const hostRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const [cursor, setCursor] = useState<{ index: number; left: number; flip: boolean } | null>(null);
  /** Only the chart being pointed at or focused shows its readout; the others just follow the crosshair. */
  const [reading, setReading] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const styles = getComputedStyle(host);
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const font = `11px ${styles.fontFamily}`;
    const axis = { stroke: token("--text-subtle"), font, ticks: { show: false }, border: { show: false } };

    // Drawn in order, so the period before sits underneath.
    const strokes = [...spec.lines].reverse().flatMap(strokesOf);

    const plot = new uPlot(
      {
        width: host.clientWidth,
        height: CHART_HEIGHT,
        padding: [8, 20, 0, 0],
        legend: { show: false },
        cursor: { y: false, drag: { setScale: false, x: false, y: false }, sync: { key: "dreamer-metrics" }, points: { size: 8, width: 2, stroke: token("--surface") } },
        scales: { y: { range: (_u, _min, max) => [0, Math.max(1, (max ?? 0) * 1.15)] } },
        axes: [
          {
            ...axis,
            size: 24,
            gap: 6,
            space: 64,
            grid: { show: false },
            incrs: range === "1h" || range === "24h" ? TIME_STEPS : DAY_STEPS,
            values: (_u, splits) => splits.map((s) => formatAxisTime(s, range)),
          },
          {
            ...axis,
            size: 52,
            gap: 8,
            space: 44,
            grid: { stroke: token("--border"), width: 1 },
            incrs: spec.unit === "bytes" ? BYTE_STEPS : DECIMAL_STEPS,
            values: (_u, splits) => splits.map((v) => (spec.unit === "count" ? formatCompactNumber(v) : formatUnit(v, spec.unit))),
          },
        ],
        series: [
          {},
          ...strokes.map(({ line, dash }): uPlot.Series => {
            const stroke = token(STROKE[line.tone]);
            const fill = line.area ? FILL[line.tone] : undefined;
            return {
              label: line.label,
              stroke,
              width: line.tone === "previous" ? 1.5 : 2,
              dash,
              fill: fill && token(fill),
              points: { show: true, size: 6, fill: stroke, stroke, filter: (u, index) => isolatedPoints(u.data[index]) },
            };
          }),
        ],
        hooks: {
          setCursor: [
            (u) => {
              const { idx, left } = u.cursor;
              if (idx == null || (left ?? -1) < 0) return setCursor(null);
              const x = u.over.offsetLeft + u.valToPos(times[idx], "x");
              setCursor({ index: idx, left: x, flip: x > u.width / 2 });
            },
          ],
        },
      },
      [times, ...strokes.map((stroke) => stroke.values)],
      host,
    );
    plotRef.current = plot;

    const resize = new ResizeObserver(() => {
      if (host.clientWidth > 0) plot.setSize({ width: host.clientWidth, height: CHART_HEIGHT });
    });
    resize.observe(host);
    return () => {
      resize.disconnect();
      plot.destroy();
      plotRef.current = null;
      setCursor(null);
    };
    // The theme decides what the tokens resolve to.
  }, [spec, times, range, theme]);

  function moveTo(index: number | null) {
    const plot = plotRef.current;
    if (!plot) return;
    plot.setCursor(index === null ? { left: -10, top: -10 } : { left: plot.valToPos(times[index], "x"), top: 10 });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = times.length - 1;
    const at = cursor?.index;
    let next: number | null;
    if (event.key === "ArrowRight") next = at === undefined ? 0 : Math.min(last, at + 1);
    else if (event.key === "ArrowLeft") next = at === undefined ? last : Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key === "Escape") next = null;
    else return;
    event.preventDefault();
    setReading(true);
    moveTo(next);
  }

  const step = times.length > 1 ? times[1] - times[0] : 0;

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={`${spec.title} chart. Use the arrow keys to read each point, or switch to the table.`}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        setReading(false);
        moveTo(null);
      }}
      onPointerEnter={() => setReading(true)}
      onPointerLeave={() => setReading(false)}
      className={cn("relative rounded-chip", focusRing)}
      style={{ height: CHART_HEIGHT }}
    >
      <div
        ref={hostRef}
        aria-hidden
        className="touch-pan-y [&_.u-cursor-x]:border-solid! [&_.u-cursor-x]:border-text-subtle!"
      />
      {reading && cursor && (
        <div
          role="status"
          className={cn(
            "pointer-events-none absolute top-2 z-10 flex min-w-32 flex-col gap-1 whitespace-nowrap rounded-control border border-border bg-surface-raised px-2.5 py-1.5 shadow-popover",
            cursor.flip ? "-translate-x-full -ml-3" : "ml-3",
          )}
          style={{ left: cursor.left }}
        >
          <span className="text-caption text-text-muted">
            {formatPointSpan(times[cursor.index], step)}
            {cursor.index === times.length - 1 && ", so far"}
          </span>
          {spec.lines.map((line) => {
            const value = line.values[cursor.index];
            return (
              <span key={line.label} className="flex items-center gap-2 text-caption">
                <LineKey tone={line.tone} />
                <span className="text-body-strong text-text tabular">{value == null ? "Too few requests" : formatUnit(value, spec.unit)}</span>
                <span className="text-text-muted">{line.label}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
