"use client";

import dynamic from "next/dynamic";
import { ChartLine as ChartIcon, Table } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { focusRing } from "@/components/ui/styles";
import type { MetricsRange } from "@/lib/dashboard-types";
import { formatPointSpan, formatUnit, type ChartSpec } from "@/lib/metrics-view";
import { cn } from "@/lib/utils";
import { CHART_HEIGHT, LineKey } from "./chart-parts";

// uPlot stays out of the page's own bundle and is fetched with the first chart.
const TimeSeriesPlot = dynamic(() => import("./TimeSeriesPlot"), {
  ssr: false,
  loading: () => <Skeleton className="h-52 w-full" />,
});

/** One chart with its legend, and the same numbers as a table. */
export function MetricChartCard({ spec, times, range }: { spec: ChartSpec; times: number[]; range: MetricsRange }) {
  const [asTable, setAsTable] = useState(false);

  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex min-h-8 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-body-strong text-text">
            {spec.title}
            {spec.hint && <span className="ml-2 text-caption text-text-subtle">{spec.hint}</span>}
          </h3>
          {spec.lines.length > 1 && !spec.empty && (
            <ul aria-label="Legend" className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {spec.lines.map((line) => (
                <li key={line.label} className="flex items-center gap-1.5 text-caption text-text-muted">
                  <LineKey tone={line.tone} />
                  {line.label}
                </li>
              ))}
            </ul>
          )}
        </div>
        {!spec.empty && (
          <IconButton
            icon={asTable ? ChartIcon : Table}
            label={asTable ? `Show ${spec.title.toLowerCase()} as a chart` : `Show ${spec.title.toLowerCase()} as a table`}
            size="sm"
            onClick={() => setAsTable(!asTable)}
          />
        )}
      </div>
      {spec.empty ? (
        <p className="flex items-center justify-center text-center text-body text-text-muted" style={{ height: CHART_HEIGHT }}>
          <span className="max-w-xs">{spec.empty}</span>
        </p>
      ) : asTable ? (
        <SeriesTable spec={spec} times={times} />
      ) : (
        <TimeSeriesPlot spec={spec} times={times} range={range} />
      )}
    </Card>
  );
}

/** Newest first: what a reader opens the table for is usually the last few points. */
function SeriesTable({ spec, times }: { spec: ChartSpec; times: number[] }) {
  const step = times.length > 1 ? times[1] - times[0] : 0;
  return (
    <div tabIndex={0} role="region" aria-label={`${spec.title} table`} className={cn("overflow-auto rounded-chip", focusRing)} style={{ height: CHART_HEIGHT }}>
      <table className="w-full text-caption tabular">
        <thead className="sticky top-0 bg-surface text-text-muted">
          <tr className="border-b border-border">
            <th scope="col" className="py-1.5 pr-3 text-left font-medium">
              Time
            </th>
            {spec.lines.map((line) => (
              <th key={line.label} scope="col" className="py-1.5 pl-3 text-right font-medium">
                {line.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {times
            .map((time, i) => (
              <tr key={time} className="border-b border-border last:border-0">
                <th scope="row" className="whitespace-nowrap py-1.5 pr-3 text-left font-normal text-text-muted">
                  {formatPointSpan(time, step)}
                  {i === times.length - 1 && ", so far"}
                </th>
                {spec.lines.map((line) => {
                  const value = line.values[i];
                  return (
                    <td key={line.label} className={cn("whitespace-nowrap py-1.5 pl-3 text-right", value == null ? "text-text-subtle" : "text-text")}>
                      {value == null ? "Too few" : formatUnit(value, spec.unit)}
                    </td>
                  );
                })}
              </tr>
            ))
            .reverse()}
        </tbody>
      </table>
    </div>
  );
}
