"use client";

import { Calendar, ChevronDown, GitBranch, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FilterChip } from "@/components/ui/FilterChip";
import { Input } from "@/components/ui/Input";
import { Menu, MenuRadioGroup, MenuRadioItem } from "@/components/ui/Menu";
import { Select, type SelectOption } from "@/components/ui/Select";
import { Tabs } from "@/components/ui/Tabs";
import type { DeploymentStatus } from "@/lib/dashboard-types";
import { DEPLOYMENT_STATUS_META } from "@/lib/deployment-status";

type DeploymentEnvironmentFilter = "PRODUCTION" | "PREVIEW";

export interface DeploymentFilters {
  branch: string;
  status: DeploymentStatus | "";
  environment: DeploymentEnvironmentFilter | "";
  /** The preset behind dateFrom, for the button label and the chip. */
  datePreset: DatePreset | "";
  /** ISO timestamps, sent as the API's from/to query. */
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_DEPLOYMENT_FILTERS: DeploymentFilters = {
  branch: "",
  status: "",
  environment: "",
  datePreset: "",
  dateFrom: "",
  dateTo: "",
};

type DatePreset = "24h" | "7d" | "30d";
type DateOption = DatePreset | "ANY";

const HOUR_MS = 60 * 60 * 1000;

const DATE_PRESETS: { value: DatePreset; label: string; ms: number }[] = [
  { value: "24h", label: "Last 24 hours", ms: 24 * HOUR_MS },
  { value: "7d", label: "Last 7 days", ms: 7 * 24 * HOUR_MS },
  { value: "30d", label: "Last 30 days", ms: 30 * 24 * HOUR_MS },
];

/** Start of a "last N" window, as the ISO timestamp the API's dateFrom expects. */
function presetStart(ms: number): string {
  return new Date(Date.now() - ms).toISOString();
}

export function hasActiveFilters(filters: DeploymentFilters): boolean {
  return Boolean(filters.branch.trim() || filters.status || filters.environment || filters.dateFrom || filters.dateTo);
}

// LAUNCHING reads "Queued" too, so it isn't offered separately.
const FILTERABLE_STATUSES: DeploymentStatus[] = [
  "QUEUED", "BUILDING", "UPLOADING", "STARTING", "RUNNING",
  "SLEEPING", "WAKING", "STOPPED", "FAILED", "CANCELLED", "ERROR",
];

type StatusOption = DeploymentStatus | "ALL";

const STATUS_OPTIONS: SelectOption<StatusOption>[] = [
  { value: "ALL", label: "All statuses" },
  ...FILTERABLE_STATUSES.map((status) => ({ value: status, label: DEPLOYMENT_STATUS_META[status].label })),
];

type EnvironmentOption = DeploymentEnvironmentFilter | "ALL";

export function DeploymentFilterBar({
  filters,
  onChange,
}: {
  filters: DeploymentFilters;
  onChange: (filters: DeploymentFilters) => void;
}) {
  function update<K extends keyof DeploymentFilters>(key: K, value: DeploymentFilters[K]) {
    onChange({ ...filters, [key]: value });
  }

  const chips: { key: keyof DeploymentFilters; label: string; value: string }[] = [];
  if (filters.branch.trim()) chips.push({ key: "branch", label: "Branch", value: filters.branch.trim() });
  if (filters.status) chips.push({ key: "status", label: "Status", value: DEPLOYMENT_STATUS_META[filters.status].label });
  if (filters.environment) {
    chips.push({ key: "environment", label: "Environment", value: filters.environment === "PRODUCTION" ? "Production" : "Preview" });
  }
  const activePreset = DATE_PRESETS.find((preset) => preset.value === filters.datePreset);
  if (activePreset) chips.push({ key: "datePreset", label: "Date", value: activePreset.label });

  function setDatePreset(option: DateOption) {
    const preset = DATE_PRESETS.find((p) => p.value === option);
    onChange({
      ...filters,
      datePreset: preset ? preset.value : "",
      dateFrom: preset ? presetStart(preset.ms) : "",
      dateTo: "",
    });
  }

  function removeChip(key: keyof DeploymentFilters) {
    if (key === "datePreset") setDatePreset("ANY");
    else update(key, "");
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:w-48 sm:flex-none">
            <GitBranch
              width={14}
              height={14}
              strokeWidth={1.75}
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-subtle"
            />
            <Input
              mono
              value={filters.branch}
              onChange={(e) => update("branch", e.target.value)}
              placeholder="Branch"
              aria-label="Filter by branch"
              spellCheck={false}
              autoCapitalize="off"
              className="pl-8"
            />
          </div>
          <Select<StatusOption>
            aria-label="Filter by status"
            value={filters.status || "ALL"}
            onValueChange={(value) => update("status", value === "ALL" ? "" : value)}
            options={STATUS_OPTIONS}
            className="w-40"
          />
          <Tabs<EnvironmentOption>
            aria-label="Filter by environment"
            variant="segmented"
            value={filters.environment || "ALL"}
            onValueChange={(value) => update("environment", value === "ALL" ? "" : value)}
            items={[
              { value: "ALL", label: "All" },
              { value: "PRODUCTION", label: "Production" },
              { value: "PREVIEW", label: "Preview" },
            ]}
          />
        </div>

        <Menu
          align="start"
          trigger={
            <Button variant="secondary" icon={Calendar} iconRight={ChevronDown} className="self-start lg:self-auto">
              {activePreset ? activePreset.label : "Date"}
            </Button>
          }
        >
          <MenuRadioGroup<DateOption> value={filters.datePreset || "ANY"} onValueChange={setDatePreset}>
            <MenuRadioItem value="ANY">Any time</MenuRadioItem>
            {DATE_PRESETS.map((preset) => (
              <MenuRadioItem key={preset.value} value={preset.value}>
                {preset.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </Menu>
      </div>

      {chips.length > 0 && (
        <ul aria-label="Applied filters" className="flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <li key={chip.key} className="min-w-0">
              <FilterChip label={chip.label} value={chip.value} onRemove={() => removeChip(chip.key)} />
            </li>
          ))}
          <li>
            <Button variant="ghost" size="sm" icon={X} onClick={() => onChange(EMPTY_DEPLOYMENT_FILTERS)}>
              Clear filters
            </Button>
          </li>
        </ul>
      )}
    </div>
  );
}
