import { describe, expect, it } from "vitest";
import type { MetricTotals, ProjectMetricsSummary, SiteHealth } from "../../../frontend/lib/dashboard-types";
import { chartSpecs, describeHealth, formatLatency, formatRate, headlineStats } from "../../../frontend/lib/metrics-view";
import { MAX_LINES, mergeLogLines } from "../../../frontend/lib/runtime-logs";

function totals(overrides: Partial<MetricTotals> = {}): MetricTotals {
  return {
    requests: 1_000, visits: 400, status2xx: 990, status3xx: 0, status4xx: 0, status5xx: 10, errorRate: 0.01, serverErrorRate: 0.01,
    avgResponseTimeMs: 100, p50Ms: 80, p95Ms: 300, latencySamples: 1_000, maxResponseTimeMs: 900, bytesTransferred: 2_048, ...overrides,
  };
}

function summary(now: Partial<MetricTotals> = {}, before: Partial<MetricTotals> = {}): ProjectMetricsSummary {
  const point = { timestamp: "2026-12-25T10:00:00Z", requests: 5, visits: 1, status2xx: 5, status3xx: 0, status4xx: 0, status5xx: 0, avgResponseTimeMs: 1, p50Ms: null, p95Ms: null, bytesTransferred: 1 };
  return {
    range: "24h",
    totals: totals(now),
    previousTotals: totals(before),
    comparedToPreviousPeriod: { requests: 10, visits: 10, errorRate: 10, serverErrorRate: 10, avgResponseTimeMs: 10, p50Ms: null, p95Ms: 25, bytesTransferred: 10 },
    series: [point],
    previousSeries: [point],
    minSamples: { p50: 20, p95: 100 },
  };
}

const stat = (s: ProjectMetricsSummary, label: string) => headlineStats(s).find((x) => x.label === label)!;

describe("headlineStats", () => {
  it("explains a missing percentile instead of showing a number", () => {
    expect(stat(summary({ requests: 40, p95Ms: null, latencySamples: 40 }), "p95 response")).toMatchObject({ value: "—", note: "Needs 100 requests, has 40" });
    expect(stat(summary({ p95Ms: null, latencySamples: 0 }), "p95 response")).toMatchObject({ value: "—", note: "Not measured yet" });
  });

  it("gives no percentage against a handful of requests", () => {
    expect(stat(summary({}, { requests: 2 }), "Requests").note).toBe("2 in the previous 24 hours");
    expect(stat(summary({}, { requests: 2 }), "Server error rate").note).toBe("Too few requests to compare");
    expect(stat(summary(), "Requests").note).toBeUndefined();
  });

  it("works with an API from before percentiles", () => {
    const old = summary({ p50Ms: undefined, p95Ms: undefined, latencySamples: undefined, serverErrorRate: undefined });
    delete old.previousTotals;
    delete old.previousSeries;
    delete old.minSamples;
    expect(stat(old, "Server error rate").value).toBe("1");
    expect(stat(old, "p95 response").value).toBe("—");
    expect(chartSpecs(old, true).every((spec) => spec.lines.every((line) => line.tone !== "previous"))).toBe(true);
  });
});

describe("formatting", () => {
  it.each([[84.4, "84 ms"], [1_240, "1.24 s"], [30_000, "30+ s"]])("%d ms reads %s", (ms, text) => expect(formatLatency(ms)).toBe(text));
  it("never rounds a real error rate down to zero", () => {
    expect(formatRate(0.00001)).toBe("<0.01");
    expect(formatRate(0)).toBe("0");
  });
});

describe("chartSpecs", () => {
  it("says why there is no latency line", () => {
    const latency = (s: ProjectMetricsSummary) => chartSpecs(s, true).find((c) => c.id === "latency")!;
    expect(latency(summary({ latencySamples: 0 })).empty).toMatch(/Not measured/);
    expect(latency(summary({ latencySamples: 12 })).empty).toMatch(/Too few requests/);
  });
});

describe("describeHealth", () => {
  const health: SiteHealth = { status: "healthy", reason: null, windowMinutes: 30, requests: 200, serverErrors: 1, p95Ms: 300, usualP95Ms: 280, lastRequestAt: null };
  it("states what was measured", () => {
    expect(describeHealth(health).detail).toBe("200 requests in the last 30 minutes, 1 failed. 95% were answered within 300 ms.");
    expect(describeHealth({ ...health, p95Ms: null, serverErrors: 0 }).detail).toBe("200 requests in the last 30 minutes, none failed.");
    expect(describeHealth({ ...health, status: "idle" }).title).toBe("No requests in the last 30 minutes");
  });
});

describe("mergeLogLines", () => {
  const line = (id: string, second: number) => ({ id, timestamp: new Date(second * 1000).toISOString(), message: id, level: "INFO" as const, source: "app" as const, truncated: false });
  it("puts late lines in their place and drops repeats", () => {
    const merged = mergeLogLines([line("a", 1), line("c", 3)], [line("c", 3), line("b", 2), line("d", 4)]);
    expect(merged.map((l) => l.id)).toEqual(["a", "b", "c", "d"]);
  });
  it("returns the same list when a poll brings nothing new", () => {
    const current = [line("a", 1)];
    expect(mergeLogLines(current, [line("a", 1)])).toBe(current);
  });
  it("keeps the newest lines within the limit", () => {
    const merged = mergeLogLines(Array.from({ length: MAX_LINES }, (_, i) => line(`l${i}`, i)), [line("new", MAX_LINES)]);
    expect(merged).toHaveLength(MAX_LINES);
    expect(merged.at(-1)!.id).toBe("new");
  });
});
