import type { MetricsRange, MetricsSeriesPoint, ProjectMetricsSummary, SiteHealth } from "./dashboard-types";
import { formatBytes, formatCompactNumber, formatRelativeTime, pluralize } from "./format";

/** Slowest latency the proxies tell apart (the last histogram bound). */
const MAX_MEASURED_MS = 30_000;
/** Under this many requests in either period a percentage is noise ("+100%" for one more visit). */
const MIN_FOR_PERCENT = 20;

export const PREVIOUS_PERIOD: Record<MetricsRange, string> = {
  "1h": "previous hour",
  "24h": "previous 24 hours",
  "7d": "previous 7 days",
  "30d": "previous 30 days",
};

export const RANGE_PHRASE: Record<MetricsRange, string> = {
  "1h": "the last hour",
  "24h": "the last 24 hours",
  "7d": "the last 7 days",
  "30d": "the last 30 days",
};

/** "84 ms", "1.24 s", "30+ s". */
export function formatLatency(ms: number): string {
  const [value, unit] = latencyParts(ms);
  return `${value} ${unit}`;
}

export function latencyParts(ms: number): [value: string, unit: string] {
  if (ms >= MAX_MEASURED_MS) return [`${MAX_MEASURED_MS / 1000}+`, "s"];
  if (ms >= 1000) return [(ms / 1000).toLocaleString("en-US", { maximumFractionDigits: ms >= 10_000 ? 1 : 2 }), "s"];
  return [Math.round(ms).toLocaleString("en-US"), "ms"];
}

/** 0.0004 -> "0.04", never a rounded-down "0" for a rate that isn't zero. */
export function formatRate(rate: number): string {
  const percent = rate * 100;
  if (percent > 0 && percent < 0.01) return "<0.01";
  return percent.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export interface Stat {
  label: string;
  value: string;
  unit?: string;
  /** Exact value for the hover title when `value` is compact. */
  exact?: string;
  change: number | null;
  /** Shown instead of the change, when a percentage would mislead. */
  note?: string;
  invert?: boolean;
  neutral?: boolean;
}

/** The headline numbers, with a reason in place of anything that can't be stated honestly. */
export function headlineStats(summary: ProjectMetricsSummary): Stat[] {
  const { totals, previousTotals, comparedToPreviousPeriod: change, minSamples, range } = summary;
  const period = PREVIOUS_PERIOD[range];
  // Older APIs only send the deprecated visitors field, and no previous totals.
  const visits = totals.visits ?? totals.visitors ?? 0;
  const before = previousTotals;
  const fewBefore = before !== undefined && before.requests < MIN_FOR_PERCENT;
  const fewNow = totals.requests < MIN_FOR_PERCENT;

  const volumeNote = (previous: string) => (fewBefore && before.requests > 0 ? `${previous} in the ${period}` : undefined);
  const rateNote = (fewBefore && before.requests > 0) || (fewNow && before?.requests) ? "Too few requests to compare" : undefined;

  const latency = (label: string, value: number | null | undefined, delta: number | null | undefined, needed: number): Stat => {
    if (value === null || value === undefined) {
      const samples = totals.latencySamples ?? 0;
      return {
        label,
        value: "—",
        change: null,
        note: samples === 0 && totals.requests > 0 ? "Not measured yet" : `Needs ${needed} requests, has ${samples.toLocaleString("en-US")}`,
      };
    }
    const [number, unit] = latencyParts(value);
    const comparable = delta !== null && delta !== undefined;
    return { label, value: number, unit, change: delta ?? null, note: comparable ? undefined : `Not enough data in the ${period}`, invert: true };
  };

  const serverErrorRate = totals.serverErrorRate ?? (totals.requests > 0 ? totals.status5xx / totals.requests : 0);
  return [
    {
      label: "Requests",
      value: formatCompactNumber(totals.requests),
      exact: totals.requests.toLocaleString("en-US"),
      change: change.requests,
      note: volumeNote(String(before?.requests)),
      neutral: true,
    },
    {
      label: "Visits",
      value: formatCompactNumber(visits),
      exact: `About ${visits.toLocaleString("en-US")} visits`,
      change: change.visits ?? change.visitors ?? null,
      note: volumeNote(String(before?.visits)),
      neutral: true,
    },
    {
      label: "Server error rate",
      value: formatRate(serverErrorRate),
      unit: "%",
      exact: `${totals.status5xx.toLocaleString("en-US")} of ${pluralize(totals.requests, "request")}`,
      change: change.serverErrorRate ?? null,
      // 0% before and some now has no percentage: say what it was.
      note: rateNote ?? (before && before.requests > 0 && before.status5xx === 0 && totals.status5xx > 0 ? `0% in the ${period}` : undefined),
      invert: true,
    },
    latency("Median response", totals.p50Ms, change.p50Ms, minSamples?.p50 ?? 20),
    latency("p95 response", totals.p95Ms, change.p95Ms, minSamples?.p95 ?? 100),
    {
      label: "Data transferred",
      value: formatBytes(totals.bytesTransferred).split(" ")[0],
      unit: formatBytes(totals.bytesTransferred).split(" ")[1],
      change: change.bytesTransferred ?? null,
      note: volumeNote(formatBytes(before?.bytesTransferred ?? 0)),
      neutral: true,
    },
  ];
}

export interface HealthCopy {
  title: string;
  detail: string;
}

/** What the banner says. Every number in it is measured; nothing is inferred from silence. */
export function describeHealth(health: SiteHealth): HealthCopy {
  const span = `the last ${health.windowMinutes} minutes`;
  const requests = pluralize(health.requests, "request");
  const speed = health.p95Ms === null ? "" : ` 95% were answered within ${formatLatency(health.p95Ms)}.`;
  const failed = health.serverErrors === 0 ? "none failed" : `${health.serverErrors.toLocaleString("en-US")} failed`;

  switch (health.status) {
    case "offline":
      return { title: "Nothing is live", detail: "Deploy this project to get a live URL and start measuring it." };
    case "idle":
      return {
        title: `No requests in ${span}`,
        detail: health.lastRequestAt
          ? `The last one came ${formatRelativeTime(health.lastRequestAt)}. Without traffic there is nothing to judge the site by.`
          : "Without traffic there is nothing to judge the site by.",
      };
    case "quiet":
      return { title: "Too little traffic to judge", detail: `${requests} in ${span}, ${failed}.` };
    case "failing":
      return {
        title: "The site is failing",
        detail: `${health.serverErrors.toLocaleString("en-US")} of ${requests} in ${span} ended in a server error (5xx).`,
      };
    case "degraded":
      return health.reason === "slow"
        ? {
            title: "The site is slower than usual",
            detail: `95% of requests in ${span} were answered within ${formatLatency(health.p95Ms ?? 0)}, against ${formatLatency(health.usualP95Ms ?? 0)} over the day before.`,
          }
        : {
            title: "Some requests are failing",
            detail: `${health.serverErrors.toLocaleString("en-US")} of ${requests} in ${span} ended in a server error (5xx).`,
          };
    case "healthy":
      return { title: "The site is healthy", detail: `${requests} in ${span}, ${failed}.${speed}` };
  }
}

export interface ChartLine {
  label: string;
  /** One value per point; null where there isn't enough data for one. */
  values: (number | null)[];
  /** accent and danger carry meaning, ink is the companion line, previous the period before. */
  tone: "accent" | "danger" | "ink" | "previous";
  /** Fill down to the baseline. */
  area?: boolean;
}

export interface ChartSpec {
  id: "requests" | "latency" | "errors" | "bandwidth";
  title: string;
  hint?: string;
  lines: ChartLine[];
  unit: "count" | "ms" | "bytes";
  /** Shown instead of an empty plot. */
  empty?: string;
}

export function formatUnit(value: number, unit: ChartSpec["unit"]): string {
  if (unit === "ms") return formatLatency(value);
  if (unit === "bytes") return formatBytes(value);
  return value.toLocaleString("en-US");
}

/** The four charts, all over the same points so their crosshairs line up. */
export function chartSpecs(summary: ProjectMetricsSummary, compare: boolean): ChartSpec[] {
  const { series, previousSeries, totals, minSamples } = summary;
  const pick = (points: MetricsSeriesPoint[], key: keyof MetricsSeriesPoint) => points.map((p) => (p[key] ?? null) as number | null);
  const previous = (key: keyof MetricsSeriesPoint, label = "Previous period"): ChartLine[] =>
    compare && previousSeries?.length === series.length ? [{ label, values: pick(previousSeries, key), tone: "previous" }] : [];

  const p50 = pick(series, "p50Ms");
  const p95 = pick(series, "p95Ms");
  const measured = p50.some((v) => v !== null);
  const needed = minSamples ?? { p50: 20, p95: 100 };

  return [
    {
      id: "requests",
      title: "Requests",
      unit: "count",
      lines: [{ label: "Requests", values: pick(series, "requests"), tone: "accent", area: true }, ...previous("requests")],
    },
    {
      id: "latency",
      title: "Response time",
      hint: "Until the first byte",
      unit: "ms",
      lines: [
        { label: "p95", values: p95, tone: "accent" },
        { label: "Median", values: p50, tone: "ink" },
        ...previous("p95Ms", "Previous p95"),
      ],
      empty: measured
        ? undefined
        : (totals.latencySamples ?? 0) === 0
          ? "Not measured in this range yet. New requests will show up here."
          : `Too few requests to draw. Each point needs ${needed.p50} for a median and ${needed.p95} for a p95.`,
    },
    {
      id: "errors",
      title: "Errors",
      unit: "count",
      lines: [
        { label: "Server (5xx)", values: pick(series, "status5xx"), tone: "danger", area: true },
        { label: "Client (4xx)", values: pick(series, "status4xx"), tone: "ink" },
        ...previous("status5xx", "Previous 5xx"),
      ],
    },
    {
      id: "bandwidth",
      title: "Data transferred",
      unit: "bytes",
      lines: [{ label: "Data", values: pick(series, "bytesTransferred"), tone: "accent", area: true }, ...previous("bytesTransferred")],
    },
  ];
}

export function formatAxisTime(seconds: number, range: MetricsRange): string {
  const date = new Date(seconds * 1000);
  return range === "1h" || range === "24h"
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The time a point covers: "Dec 25, 14:00 to 14:30", or "Dec 24, 14:00 to Dec 25, 14:00". */
export function formatPointSpan(seconds: number, widthSeconds: number): string {
  const from = new Date(seconds * 1000);
  const to = new Date((seconds + widthSeconds) * 1000);
  const day = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${day(from)}, ${time(from)} to ${day(from) === day(to) ? "" : `${day(to)}, `}${time(to)}`;
}
