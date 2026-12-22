"use client";

import { Activity, ExternalLink, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import { MetricStatCard } from "@/components/dashboard/MetricStatCard";
import { MetricsLineChart, type ChartTone, type MetricKey } from "@/components/dashboard/MetricsLineChart";
import { MetricsRangeFilter } from "@/components/dashboard/MetricsRangeFilter";
import { StatusBreakdownBar } from "@/components/dashboard/StatusBreakdownBar";
import { ButtonLink } from "@/components/ui/Button";
import { ToolbarDivider } from "@/components/ui/ButtonGroup";
import { Callout, ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { getProjectMetrics } from "@/lib/dashboard-api";
import type { MetricsRange, ProjectMetricsSummary } from "@/lib/dashboard-types";
import { formatBytes, formatCompactNumber } from "@/lib/format";
import { useProject } from "@/lib/project-context";
import { getProductionUrl, useProjects } from "@/lib/projects-context";
import { cn } from "@/lib/utils";

const CHART_METRICS: { value: MetricKey; label: string; tone: ChartTone }[] = [
  { value: "requests", label: "Requests", tone: "accent" },
  { value: "visits", label: "Visits", tone: "accent" },
  { value: "errors", label: "Errors", tone: "danger" },
  { value: "avgResponseTimeMs", label: "Response time", tone: "accent" },
];

const PREVIOUS_PERIOD: Record<MetricsRange, string> = {
  "1h": "previous hour",
  "24h": "previous 24 hours",
  "7d": "previous 7 days",
  "30d": "previous 30 days",
};

const RANGE_PHRASE: Record<MetricsRange, string> = {
  "1h": "the last hour",
  "24h": "the last 24 hours",
  "7d": "the last 7 days",
  "30d": "the last 30 days",
};

// api-server flushes Redis into Postgres every 2 minutes (see
// src/index.ts's METRICS_FLUSH_INTERVAL_MS); polling faster than that
// would just re-fetch the same rows.
const POLL_INTERVAL_MS = 120_000;

function formatMs(value: number): string {
  return `${Math.round(value).toLocaleString("en-US")} ms`;
}

function formatAxisTime(iso: string, range: MetricsRange): string {
  const date = new Date(iso);
  if (range === "1h" || range === "24h") {
    return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatPointTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

interface MetricsState {
  data: ProjectMetricsSummary | null;
  fetchedAt: Date | null;
  /** The last failure, tagged with the range it was for. */
  error: { range: MetricsRange; cause: unknown } | null;
}

export default function MetricsPage() {
  const { project } = useProject();
  const { findProject } = useProjects();
  const liveUrl = getProductionUrl(findProject(project.id));

  const [range, setRange] = useState<MetricsRange>("24h");
  const [chartMetric, setChartMetric] = useState<MetricKey>("requests");
  const [state, setState] = useState<MetricsState>({ data: null, fetchedAt: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    let cancelled = false;

    function load() {
      getProjectMetrics(project.id, range)
        .then((data) => {
          if (!cancelled) setState({ data, fetchedAt: new Date(), error: null });
        })
        .catch((cause) => {
          if (!cancelled) setState((prev) => ({ ...prev, error: { range, cause } }));
        })
        .finally(() => {
          if (!cancelled) setRetrying(false);
        });
    }

    load();
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [project.id, range, reloadKey]);

  function retry() {
    setRetrying(true);
    setReloadKey((key) => key + 1);
  }

  const { data, fetchedAt } = state;
  const error = state.error?.range === range ? state.error.cause : null;
  const current = data && data.range === range ? data : null;
  // While a new range loads, the previous one stays on screen, dimmed, so nothing jumps.
  const shown = current ?? (error ? null : data);
  const switching = shown !== null && current === null;

  const header = (
    <PageHeader
      level={2}
      title="Metrics"
      description="Traffic and performance of the live deployment, compared with the period before."
      meta={
        fetchedAt ? (
          <span>
            Updated <RelativeTime date={fetchedAt} /> · refreshes every 2 minutes
          </span>
        ) : undefined
      }
      actions={
        <>
          <MetricsRangeFilter value={range} onChange={setRange} />
          <ToolbarDivider />
          <IconButton icon={RotateCw} label="Refresh metrics" variant="outline" loading={retrying} onClick={retry} />
        </>
      }
    />
  );

  let body: React.ReactNode;

  if (!shown && error) {
    body = <ErrorCallout title="Couldn't load metrics" error={error} onRetry={retry} retrying={retrying} />;
  } else if (!shown) {
    body = <MetricsSkeleton />;
  } else if (shown.totals.requests === 0) {
    body = (
      <EmptyState
        icon={Activity}
        title={`No traffic in ${RANGE_PHRASE[range]}`}
        description={
          liveUrl
            ? "Metrics appear here once requests reach the live URL. New data lands every 2 minutes."
            : "Metrics appear here once the project is live and requests reach its URL. Deploy it to get a live URL."
        }
        action={
          liveUrl ? (
            <ButtonLink href={liveUrl} external variant="secondary" iconRight={ExternalLink}>
              Open live site
            </ButtonLink>
          ) : undefined
        }
        className={cn("transition-opacity duration-fast", switching && "opacity-60")}
      />
    );
  } else {
    const { totals, comparedToPreviousPeriod: change } = shown;
    // Older APIs only send the deprecated visitors field.
    const visits = totals.visits ?? totals.visitors ?? 0;
    const period = PREVIOUS_PERIOD[shown.range];
    const metric = CHART_METRICS.find((m) => m.value === chartMetric) ?? CHART_METRICS[0];
    const isTime = metric.value === "avgResponseTimeMs";

    const stats = [
      {
        label: "Requests",
        value: formatCompactNumber(totals.requests),
        exact: totals.requests.toLocaleString("en-US"),
        change: change.requests,
        neutral: true,
      },
      {
        label: "Visits",
        value: formatCompactNumber(visits),
        exact: `About ${visits.toLocaleString("en-US")} visits`,
        change: change.visits ?? change.visitors ?? null,
        neutral: true,
      },
      {
        label: "Error rate",
        value: (totals.errorRate * 100).toFixed(2),
        unit: "%",
        change: change.errorRate,
        invert: true,
      },
      {
        label: "Avg response time",
        value: Math.round(totals.avgResponseTimeMs).toLocaleString("en-US"),
        unit: "ms",
        change: change.avgResponseTimeMs,
        invert: true,
      },
    ];

    body = (
      <div
        aria-busy={switching || undefined}
        className={cn("flex flex-col gap-4 transition-opacity duration-fast", switching && "opacity-60")}
      >
        {error !== null && (
          <Callout tone="warning" title="Couldn't refresh metrics" onRetry={retry} retrying={retrying}>
            Showing data from {fetchedAt ? <RelativeTime date={fetchedAt} /> : "the last successful load"}.
          </Callout>
        )}

        <Card>
          <dl className="grid grid-cols-2 lg:grid-cols-4">
            {stats.map((stat, i) => (
              <MetricStatCard
                key={stat.label}
                {...stat}
                periodLabel={period}
                className={cn(i % 2 === 1 && "border-l", i >= 2 && "border-t lg:border-t-0", i > 0 && "lg:border-l")}
              />
            ))}
          </dl>
        </Card>

        <Card className="flex flex-col gap-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-title-sm text-text">Over time</h3>
            <Tabs
              variant="segmented"
              aria-label="Chart metric"
              items={CHART_METRICS.map(({ value, label }) => ({ value, label }))}
              value={chartMetric}
              onValueChange={setChartMetric}
            />
          </div>
          <MetricsLineChart
            series={shown.series}
            metricKey={metric.value}
            label={metric.label}
            tone={metric.tone}
            formatAxisValue={isTime ? formatMs : formatCompactNumber}
            formatValue={isTime ? formatMs : (value) => value.toLocaleString("en-US")}
            formatAxisTime={(iso) => formatAxisTime(iso, shown.range)}
            formatTime={formatPointTime}
          />
          <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t border-border pt-4">
            <div className="flex flex-col gap-0.5">
              <dt className="text-caption text-text-muted">Peak response time</dt>
              <dd className="text-body-strong text-text tabular">{formatMs(totals.maxResponseTimeMs)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-caption text-text-muted">Data transferred</dt>
              <dd className="text-body-strong text-text tabular">{formatBytes(totals.bytesTransferred)}</dd>
            </div>
          </dl>
        </Card>

        <StatusBreakdownBar totals={totals} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}
      {body}
    </div>
  );
}

function MetricsSkeleton() {
  return (
    <SkeletonGroup label="Loading metrics" className="flex flex-col gap-4">
      <Card>
        <div className="grid grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={cn(
                "flex flex-col gap-2 border-border p-4",
                i % 2 === 1 && "border-l",
                i >= 2 && "border-t lg:border-t-0",
                i > 0 && "lg:border-l",
              )}
            >
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-4 w-36" />
            </div>
          ))}
        </div>
      </Card>
      <Card className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-8 w-72 max-w-full" />
        </div>
        <Skeleton className="h-64 w-full" />
        <div className="flex gap-8 border-t border-border pt-4">
          <Skeleton className="h-10 w-28" />
          <Skeleton className="h-10 w-28" />
        </div>
      </Card>
      <Card className="flex flex-col gap-4 p-4">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-2 w-full rounded-full" />
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      </Card>
    </SkeletonGroup>
  );
}
