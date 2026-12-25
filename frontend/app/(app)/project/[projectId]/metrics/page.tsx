"use client";

import { Activity, ExternalLink, RotateCw, ScrollText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { MetricStatCard } from "@/components/dashboard/MetricStatCard";
import { MetricsRangeFilter } from "@/components/dashboard/MetricsRangeFilter";
import { StatusBreakdownBar } from "@/components/dashboard/StatusBreakdownBar";
import { useOppy } from "@/components/mascot/mascot-context";
import { HealthBanner } from "@/components/metrics/HealthBanner";
import { MetricChartCard } from "@/components/metrics/MetricChartCard";
import { TopPathsCard } from "@/components/metrics/TopPathsCard";
import { useMetricsOppy } from "@/components/metrics/use-metrics-oppy";
import { projectSectionHref } from "@/components/shell/nav-config";
import { ButtonLink } from "@/components/ui/Button";
import { ToolbarDivider } from "@/components/ui/ButtonGroup";
import { Callout, ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { getProjectMetrics } from "@/lib/dashboard-api";
import type { MetricsRange, ProjectMetricsSummary } from "@/lib/dashboard-types";
import { chartSpecs, headlineStats, PREVIOUS_PERIOD, RANGE_PHRASE } from "@/lib/metrics-view";
import { useProject } from "@/lib/project-context";
import { getProductionUrl, useProjects } from "@/lib/projects-context";
import { useStoredChoice } from "@/lib/use-stored-choice";
import { startVisiblePolling } from "@/lib/visible-polling";
import { cn } from "@/lib/utils";

// api-server flushes Redis into Postgres every 2 minutes (see
// src/index.ts's METRICS_FLUSH_INTERVAL_MS); polling faster than that
// would just re-fetch the same rows.
const POLL_INTERVAL_MS = 120_000;

const STAT_STRIP = "grid grid-cols-2 gap-px overflow-hidden rounded-card bg-border sm:grid-cols-3 lg:grid-cols-6";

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
  const oppy = useOppy();

  const [range, setRange] = useState<MetricsRange>("24h");
  const [compare, setCompare] = useStoredChoice("dreamer:metrics-compare", ["on", "off"] as const, "on");
  const [state, setState] = useState<MetricsState>({ data: null, fetchedAt: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    let cancelled = false;

    function load() {
      return getProjectMetrics(project.id, range)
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

    const stop = startVisiblePolling(load, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      stop();
    };
  }, [project.id, range, reloadKey]);

  function retry() {
    setRetrying(true);
    setReloadKey((key) => key + 1);
  }

  function refresh() {
    oppy.play("refresh");
    retry();
  }

  const { data, fetchedAt } = state;
  const error = state.error?.range === range ? state.error.cause : null;
  const current = data && data.range === range ? data : null;
  // While a new range loads, the previous one stays on screen, dimmed, so nothing jumps.
  const shown = current ?? (error ? null : data);
  const switching = shown !== null && current === null;
  useMetricsOppy(shown?.health, switching);

  const charts = useMemo(() => (shown ? chartSpecs(shown, compare === "on") : []), [shown, compare]);
  const times = useMemo(() => (shown ? shown.series.map((point) => Date.parse(point.timestamp) / 1000) : []), [shown]);

  const header = (
    <PageHeader
      level={2}
      title="Metrics"
      description="Traffic, errors and speed of the live site."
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
          <IconButton icon={RotateCw} label="Refresh metrics" variant="outline" loading={retrying} onClick={refresh} />
        </>
      }
    />
  );

  let body: React.ReactNode;

  if (!shown && error) {
    body = <ErrorCallout title="Couldn't load metrics" error={error} onRetry={retry} retrying={retrying} />;
  } else if (!shown) {
    body = <MetricsSkeleton />;
  } else {
    const { totals, health } = shown;
    const period = PREVIOUS_PERIOD[shown.range];
    const troubled = health?.status === "failing" || health?.status === "degraded";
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

        {health && (
          <HealthBanner
            health={health}
            action={
              troubled && project.detectedDeploymentType === "DYNAMIC" ? (
                <ButtonLink href={projectSectionHref(project.id, "logs")} variant="secondary" icon={ScrollText}>
                  Open runtime logs
                </ButtonLink>
              ) : undefined
            }
          />
        )}

        {totals.requests === 0 ? (
          <EmptyState
            icon={Activity}
            title={`No traffic in ${RANGE_PHRASE[shown.range]}`}
            description={
              liveUrl
                ? "Charts appear here once requests reach the live URL. New data lands every 2 minutes."
                : "Charts appear here once the project is live and requests reach its URL."
            }
            action={
              liveUrl ? (
                <ButtonLink href={liveUrl} external variant="secondary" iconRight={ExternalLink}>
                  Open live site
                </ButtonLink>
              ) : undefined
            }
          />
        ) : (
          <>
            <Card>
              <dl className={STAT_STRIP}>
                {headlineStats(shown).map((stat) => (
                  <MetricStatCard key={stat.label} {...stat} periodLabel={period} />
                ))}
              </dl>
            </Card>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-title-sm text-text">Over time</h3>
              <Switch
                checked={compare === "on"}
                onCheckedChange={(on) => setCompare(on ? "on" : "off")}
                label={`Compare with the ${period}`}
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {charts.map((spec) => (
                <MetricChartCard key={spec.id} spec={spec} times={times} range={shown.range} />
              ))}
            </div>

            <StatusBreakdownBar totals={totals} />
            {shown.topPaths && <TopPathsCard topPaths={shown.topPaths} />}
          </>
        )}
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
      <Card className="flex items-center gap-4 p-4">
        <Skeleton className="size-9 rounded-full" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </Card>
      <Card>
        <div className={STAT_STRIP}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2 bg-surface p-4">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      </Card>
      <div className="mt-2 flex h-6 items-center justify-between gap-3">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-5 w-56" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i} className="flex flex-col gap-3 p-4">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-52 w-full" />
          </Card>
        ))}
      </div>
    </SkeletonGroup>
  );
}
