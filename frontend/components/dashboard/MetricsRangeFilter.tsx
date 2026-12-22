"use client";

import { Tabs } from "@/components/ui/Tabs";
import type { MetricsRange } from "@/lib/dashboard-types";

const RANGES: { label: string; value: MetricsRange }[] = [
  { label: "1h", value: "1h" },
  { label: "24h", value: "24h" },
  { label: "7d", value: "7d" },
  { label: "30d", value: "30d" },
];

export function MetricsRangeFilter({
  value,
  onChange,
}: {
  value: MetricsRange;
  onChange: (range: MetricsRange) => void;
}) {
  return <Tabs variant="segmented" aria-label="Time range" items={RANGES} value={value} onValueChange={onChange} />;
}
