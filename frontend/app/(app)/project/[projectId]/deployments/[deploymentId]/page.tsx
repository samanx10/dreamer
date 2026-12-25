"use client";

import { ExternalLink, GitBranch } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BuildSummary, Fact } from "@/components/dashboard/BuildSummaryCard";
import { DeploymentActions } from "@/components/dashboard/DeploymentActions";
import { ENVIRONMENT_LABELS, elapsedBuildMs, firstLine, shortHash, stripProtocol, triggerLabel } from "@/components/dashboard/deployment-display";
import { FailureCallout } from "@/components/dashboard/FailureCallout";
import { LogPanel, type LogStreamState } from "@/components/dashboard/LogPanel";
import { StateTimeline } from "@/components/dashboard/StateTimeline";
import { StuckCallout } from "@/components/dashboard/StuckCallout";
import { useNow } from "@/components/dashboard/use-now";
import { useCrumbLabel } from "@/components/shell/shell-context";
import { Badge } from "@/components/ui/Badge";
import { Callout, ErrorCallout } from "@/components/ui/Callout";
import { CopyButton } from "@/components/ui/CopyButton";
import { PageHeader } from "@/components/ui/PageHeader";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import { focusRing } from "@/components/ui/styles";
import { getDeployment, getDeploymentLogs } from "@/lib/dashboard-api";
import { TERMINAL_STATUSES } from "@/lib/dashboard-types";
import type { Deployment, DeploymentDetail, DeploymentStatus, LogLine } from "@/lib/dashboard-types";
import { isDeploymentInProgress, stuckQueuedForMs } from "@/lib/deployment-status";
import { mergeLogs } from "@/lib/log-lines";
import { useProject } from "@/lib/project-context";
import { notifyProjectsChanged } from "@/lib/projects-events";
import { useDeploymentSocket } from "@/lib/use-deployment-socket";
import { useUserEvents } from "@/lib/user-events";
import { cn } from "@/lib/utils";

export default function DeploymentDetailPage() {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <DeploymentDetailContent />
    </Suspense>
  );
}

function DeploymentDetailContent() {
  const { projectId, deploymentId } = useParams<{ projectId: string; deploymentId: string }>();
  const { project, refreshProject } = useProject();
  // Set by the new-project wizard when it redirects into the very first deployment.
  const isFirstDeploy = useSearchParams().get("firstDeploy") === "1";

  const [deployment, setDeployment] = useState<DeploymentDetail | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);
  // Whether to open a socket is decided once, from the first load: a deployment
  // that was already settled will never emit, and one that settles while we
  // watch keeps its socket so trailing log lines still arrive.
  const [watch, setWatch] = useState<boolean | null>(null);
  useCrumbLabel(deploymentId, deployment?.slug);

  const load = useCallback(async () => {
    const [detail, lines] = await Promise.all([getDeployment(deploymentId), getDeploymentLogs(deploymentId)]);
    setDeployment(detail);
    setLogs((prev) => mergeLogs(prev, lines));
    setWatch((prev) => prev ?? !TERMINAL_STATUSES.includes(detail.status));
    setError(null);
  }, [deploymentId]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getDeployment(deploymentId), getDeploymentLogs(deploymentId)])
      .then(([detail, lines]) => {
        if (cancelled) return;
        setDeployment(detail);
        setLogs(mergeLogs([], lines));
        setWatch(!TERMINAL_STATUSES.includes(detail.status));
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [deploymentId]);

  async function retry() {
    setRetrying(true);
    try {
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setRetrying(false);
    }
  }

  const handleLog = useCallback((log: LogLine) => setLogs((prev) => mergeLogs(prev, [log])), []);

  // A status event updates the pill at once, then the detail is refetched for
  // the new timeline step, build time, URL and error fields.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleStatus = useCallback(
    (status: DeploymentStatus, url: string | null) => {
      setDeployment((prev) => (prev ? { ...prev, status, url: url ?? prev.url } : prev));
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => {
        getDeployment(deploymentId)
          .then((detail) => setDeployment(detail))
          .catch(() => {
            // Keep the socket-updated state; the next status event retries.
          });
        // A finished build can change which deployment is current (RUNNING
        // makes it Live, the previous one turns Ready), so the project and the
        // shell's project list must reload too, or this page keeps the old
        // activeDeploymentId and shows "Ready" instead of "Live".
        if (TERMINAL_STATUSES.includes(status)) {
          refreshProject().catch(() => {
            // The next status event or a reload picks it up.
          });
          notifyProjectsChanged();
        }
      }, 250);
    },
    [deploymentId, refreshProject],
  );
  // Also when it was already finished on load and has no log socket: a promote
  // in another tab, or a newer deployment replacing it.
  useUserEvents((event) => {
    if (event.type === "resync") void load().catch(() => undefined);
    else if (event.deploymentId === deploymentId) handleStatus(event.status, event.url);
  });
  useEffect(() => () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
  }, []);

  // Lines and statuses sent between the first load (or a dropped connection) and joining the room.
  const lastSequence = useRef(0);
  useEffect(() => {
    lastSequence.current = logs[logs.length - 1]?.sequence ?? 0;
  }, [logs]);
  const catchUp = useCallback(() => {
    getDeploymentLogs(deploymentId, lastSequence.current)
      .then((lines) => setLogs((prev) => mergeLogs(prev, lines)))
      .catch(() => {
        // The live lines still arrive; a reload shows the rest.
      });
    getDeployment(deploymentId)
      .then((detail) => {
        setDeployment(detail);
        if (TERMINAL_STATUSES.includes(detail.status)) refreshProject().catch(() => undefined);
      })
      .catch(() => undefined);
  }, [deploymentId, refreshProject]);

  const { connected } = useDeploymentSocket(deploymentId, {
    enabled: watch === true,
    onLog: handleLog,
    onStatus: handleStatus,
    onSubscribed: catchUp,
  });

  /** After Stop, Cancel, Promote or an instant rollback: show the result now, then refetch for the new timeline step. */
  const applyUpdate = useCallback(
    (updated: Deployment) => {
      setDeployment((prev) => (prev ? { ...prev, ...updated } : prev));
      getDeployment(deploymentId)
        .then(setDeployment)
        .catch(() => undefined);
    },
    [deploymentId],
  );

  const inProgress = deployment ? isDeploymentInProgress(deployment.status) : false;
  const now = useNow(inProgress);

  if (error && !deployment) {
    return <ErrorCallout title="Couldn't load this deployment" error={error} onRetry={() => void retry()} retrying={retrying} />;
  }
  if (!deployment) return <DetailSkeleton />;

  const stuckFor = stuckQueuedForMs(deployment.status, deployment.queuedAt, now);
  const stream: LogStreamState = !inProgress || stuckFor !== null ? "ended" : connected ? "live" : "connecting";
  const isCurrent = deployment.id === project.activeDeploymentId;
  const failed = deployment.status === "FAILED" || deployment.status === "ERROR";
  const autoDeploys = project.autoDeployEnabled && project.autoDeployReady;

  return (
    <div className="flex flex-col gap-8">
      {isFirstDeploy && deployment.status === "RUNNING" && deployment.url && (
        <Callout tone="success" title="Your project is live">
          {/* Push-to-deploy also needs ENABLE_PUSH_DEPLOY on this server, which the
              API doesn't report, so the copy names that condition instead of promising it. */}
          {autoDeploys ? (
            <>
              First deployment done. Pushes to {project.defaultBranch} deploy automatically once{" "}
              <Link href="/docs/self-hosting#optional-push-to-deploy-on-git-push" className={cn("rounded-chip text-text underline", focusRing)}>
                push-to-deploy
              </Link>{" "}
              is on for this server. You can always redeploy by hand.
            </>
          ) : (
            <>
              First deployment done. To deploy on every push, turn on auto-deploy in{" "}
              <Link href={`/project/${projectId}/settings`} className={cn("rounded-chip text-text underline", focusRing)}>
                Settings
              </Link>{" "}
              and{" "}
              <Link href="/docs/self-hosting#optional-push-to-deploy-on-git-push" className={cn("rounded-chip text-text underline", focusRing)}>
                push-to-deploy
              </Link>{" "}
              on the server.
            </>
          )}
        </Callout>
      )}

      <div className="flex flex-col gap-6">
        <PageHeader
          title={
            <span className="flex min-w-0 items-center gap-3">
              <span className="truncate font-mono">{deployment.slug}</span>
              <StatusPill status={deployment.status} isCurrent={isCurrent} queuedSince={deployment.queuedAt} />
              {deployment.isPinned && <Badge outline>Pinned</Badge>}
            </span>
          }
          meta={
            <>
              <span className="tabular">
                <RelativeTime date={deployment.createdAt} prefix="Created" />
              </span>
              <span>{triggerLabel(deployment.triggeredBy)}</span>
              {deployment.outputDeletedAt && <span>Output removed, rollback rebuilds it</span>}
              <CopyButton
                variant="inline"
                text="Copy link"
                value={`${window.location.origin}/project/${projectId}/deployments/${deployment.id}`}
                className="-ml-1.5"
              />
            </>
          }
          actions={
            <DeploymentActions
              deployment={deployment}
              projectId={projectId}
              isCurrent={isCurrent}
              onStopped={applyUpdate}
            />
          }
        />

        {stuckFor !== null && <StuckCallout deployment={deployment} waitedMs={stuckFor} onCanceled={applyUpdate} />}
        {failed && <FailureCallout deployment={deployment} logs={logs} />}

        <MetaGrid deployment={deployment} />
      </div>

      <Section title="Timeline">
        <StateTimeline transitions={deployment.stateTransitions} isCurrent={isCurrent} riderId={deployment.id} />
      </Section>

      <Section title="Build">
        <BuildSummary deployment={deployment} buildMs={elapsedBuildMs(deployment, now)} />
      </Section>

      <Section title="Build logs">
        <LogPanel logs={logs} stream={stream} fileName={`${deployment.slug}-build-log`} />
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-8">
      <h3 className="text-title-sm text-text">{title}</h3>
      {children}
    </section>
  );
}

const linkClasses = cn("inline-flex min-w-0 items-center gap-1 rounded-chip hover:underline", focusRing);

function MetaGrid({ deployment }: { deployment: Deployment }) {
  const commit = firstLine(deployment.commitMessage);
  const hash = shortHash(deployment.commitHash);

  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
      <Fact label="URL" className="sm:col-span-2">
        {deployment.url ? (
          <span className="flex min-w-0 items-center gap-1">
            <a href={deployment.url} target="_blank" rel="noreferrer" className={cn(linkClasses, "font-mono text-text")}>
              <span className="truncate">{stripProtocol(deployment.url)}</span>
              <ExternalLink width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <CopyButton value={deployment.url} label="Copy URL" />
          </span>
        ) : (
          <span className="text-text-subtle">
            {isDeploymentInProgress(deployment.status) ? "Assigned when the deployment goes live" : "None, it never went live"}
          </span>
        )}
      </Fact>
      <Fact label="Commit" className="sm:col-span-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{commit ?? <span className="text-text-subtle">No commit message</span>}</span>
          {hash && deployment.commitHash && (
            <span className="flex shrink-0 items-center">
              <span className="font-mono text-caption text-text-muted">{hash}</span>
              <CopyButton value={deployment.commitHash} label="Copy commit hash" />
            </span>
          )}
        </span>
      </Fact>
      <Fact label="Branch">
        <span className="flex min-w-0 items-center gap-1">
          <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
          <span className="truncate font-mono">{deployment.branch}</span>
          <CopyButton value={deployment.branch} label="Copy branch name" />
        </span>
      </Fact>
      <Fact label="Author">
        <span className="block truncate">{deployment.commitAuthor ?? <span className="text-text-subtle">Unknown</span>}</span>
      </Fact>
      <Fact label="Environment">{ENVIRONMENT_LABELS[deployment.environment] ?? deployment.environment}</Fact>
      <Fact label="Deployed">
        {deployment.deployedAt ? <RelativeTime date={deployment.deployedAt} /> : <span className="text-text-subtle">{isDeploymentInProgress(deployment.status) ? "Not yet" : "Never"}</span>}
      </Fact>
    </dl>
  );
}

function DetailSkeleton() {
  return (
    <SkeletonGroup label="Loading deployment" className="flex flex-col gap-8">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-5 w-14 rounded-chip" />
          </div>
          <Skeleton className="h-3 w-40" />
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={cn("flex flex-col gap-1", i < 2 && "sm:col-span-2")}>
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-4 border-t border-border pt-8">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-10 w-full max-w-lg" />
      </div>
      <div className="flex flex-col gap-4 border-t border-border pt-8">
        <Skeleton className="h-6 w-28" />
        <div className="h-96 rounded-card border border-log-border bg-log-bg sm:h-120" />
      </div>
    </SkeletonGroup>
  );
}
