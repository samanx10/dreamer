"use client";

import { FileText, Rocket, RotateCw, Search, ServerOff } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useOppy } from "@/components/mascot/mascot-context";
import { RuntimeLogPanel } from "@/components/runtime-logs/RuntimeLogPanel";
import { useRuntimeLogs } from "@/components/runtime-logs/use-runtime-logs";
import { projectSectionHref } from "@/components/shell/nav-config";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Callout, ErrorCallout } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import type { RuntimeLogRange } from "@/lib/dashboard-types";
import { useProject } from "@/lib/project-context";

const RANGES: { value: RuntimeLogRange; label: string; phrase: string }[] = [
  { value: "15m", label: "15m", phrase: "15 minutes" },
  { value: "1h", label: "1h", phrase: "hour" },
  { value: "6h", label: "6h", phrase: "6 hours" },
  { value: "24h", label: "24h", phrase: "24 hours" },
  { value: "7d", label: "7d", phrase: "7 days" },
];

export default function RuntimeLogsPage() {
  const { project } = useProject();
  const oppy = useOppy();
  const [range, setRange] = useState<RuntimeLogRange>("1h");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [live, setLive] = useState(true);
  const { logs, error, loadOlder, loadingOlder, reload, reloading, polling } = useRuntimeLogs(project.id, range, search, live);

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setSearch(draft.trim());
  }

  function refresh() {
    oppy.play("refresh");
    reload();
  }

  const phrase = RANGES.find((r) => r.value === range)?.phrase;
  let body: ReactNode;

  if (!logs && error !== null) {
    body = <ErrorCallout title="Couldn't load runtime logs" error={error} onRetry={reload} retrying={reloading} />;
  } else if (!logs) {
    body = (
      <SkeletonGroup label="Loading runtime logs">
        <Skeleton className="h-120 w-full rounded-card" />
      </SkeletonGroup>
    );
  } else if (logs.state === "static") {
    body = (
      <EmptyState
        icon={FileText}
        title="This site has no runtime logs"
        description="It's served as static files, so no container runs your code. What happened during a build is in that deployment's log."
        action={<ButtonLink href={projectSectionHref(project.id, "deployments")}>Open deployments</ButtonLink>}
      />
    );
  } else if (logs.state === "not_deployed") {
    body = (
      <EmptyState
        icon={Rocket}
        title="Nothing is live yet"
        description="Runtime logs start once a deployment is live and its container runs."
        action={<ButtonLink href={projectSectionHref(project.id, "deployments")}>Open deployments</ButtonLink>}
      />
    );
  } else if (logs.state === "not_running") {
    body = (
      <EmptyState
        icon={ServerOff}
        title="The app's container is gone"
        description="Runtime logs live in the container of the live deployment, and Docker no longer has it. Deploy again to start a new one."
        action={
          <>
            <Button icon={RotateCw} loading={reloading} onClick={reload}>
              Check again
            </Button>
            <ButtonLink href={projectSectionHref(project.id, "deployments")}>Open deployments</ButtonLink>
          </>
        }
      />
    );
  } else {
    const emptyText = search
      ? `No line contains “${search}”. Search is case-sensitive.`
      : `The app printed nothing in the last ${phrase}.`;
    body = (
      <div className="flex flex-col gap-3">
        {error !== null && (
          <Callout tone="warning" title="Couldn't get newer lines" onRetry={reload} retrying={reloading}>
            Showing what was loaded before.
          </Callout>
        )}
        <RuntimeLogPanel
          key={logs.key}
          lines={logs.lines}
          polling={polling}
          hasOlder={logs.olderCursor !== null}
          loadingOlder={loadingOlder}
          onLoadOlder={() => void loadOlder()}
          emptyText={emptyText}
          fileName={`${project.slug}-runtime`}
        />
      </div>
    );
  }

  const searchable = !logs || logs.state === "ok";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        level={2}
        title="Runtime logs"
        description="What the live deployment's container prints. The logs go away when a new deployment replaces that container."
        actions={searchable ? <IconButton icon={RotateCw} label="Reload logs" variant="outline" loading={reloading} onClick={refresh} /> : undefined}
      />
      <div className="flex flex-col gap-3">
        {searchable && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <form role="search" onSubmit={submitSearch} className="flex min-w-0 flex-1 basis-64 gap-2">
              <Input
                type="search"
                mono
                value={draft}
                maxLength={200}
                onChange={(e) => {
                  setDraft(e.target.value);
                  // The clear button and an emptied field show everything again without another Enter.
                  if (e.target.value === "") setSearch("");
                }}
                placeholder="Search, case-sensitive"
                aria-label="Search runtime logs, case-sensitive"
                spellCheck={false}
                className="w-full min-w-0"
              />
              <Button type="submit" icon={Search}>
                Search
              </Button>
            </form>
            <Tabs variant="segmented" aria-label="Time range" items={RANGES.map(({ value, label }) => ({ value, label }))} value={range} onValueChange={setRange} />
            <Switch checked={live} onCheckedChange={setLive} label="Follow new lines" />
          </div>
        )}
        {body}
      </div>
    </div>
  );
}

