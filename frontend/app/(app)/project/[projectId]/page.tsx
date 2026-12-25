"use client";

import { ArrowRight, ExternalLink, GitBranch, Rocket } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BuildSummary, Fact } from "@/components/dashboard/BuildSummaryCard";
import { DeploymentMenu } from "@/components/dashboard/DeploymentMenu";
import { DeploymentRow, DeploymentRowSkeleton } from "@/components/dashboard/DeploymentRow";
import { firstLine, frameworkLabel, shortHash, stripProtocol } from "@/components/dashboard/deployment-display";
import { RequestsSparkline } from "@/components/dashboard/RequestsSparkline";
import { previousInstantTarget, RollbackButton } from "@/components/dashboard/RollbackButton";
import { GithubIcon } from "@/components/icons";
import { Mascot } from "@/components/mascot/Mascot";
import { ButtonLink } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { CopyButton } from "@/components/ui/CopyButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import { focusRing } from "@/components/ui/styles";
import { getDeployment, listDeployments } from "@/lib/dashboard-api";
import type { Deployment, Project } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { useProject } from "@/lib/project-context";
import { useProjects } from "@/lib/projects-context";
import { cn } from "@/lib/utils";

const RECENT_LIMIT = 8;

interface OverviewData {
  recent: Deployment[];
  /** The deployment serving traffic, fetched separately when it is older than the recent list. */
  active: Deployment | null;
  /** Where Roll back goes: the newest older deployment that needs no rebuild. */
  rollbackTarget: Deployment | null;
}

async function loadOverview(project: Project): Promise<OverviewData> {
  const { deployments } = await listDeployments(project.id, { limit: RECENT_LIMIT });
  let active = deployments.find((d) => d.id === project.activeDeploymentId) ?? null;
  if (!active && project.activeDeploymentId) {
    active = await getDeployment(project.activeDeploymentId).catch(() => null);
  }
  let rollbackTarget = active && previousInstantTarget(deployments, active);
  if (active && !rollbackTarget) {
    // Older than the recent list, e.g. after a run of failed builds.
    const older = await listDeployments(project.id, { status: "READY", dateTo: active.createdAt, limit: 10 }).catch(() => null);
    rollbackTarget = older && previousInstantTarget(older.deployments, active);
  }
  return { recent: deployments, active, rollbackTarget };
}

const linkClasses = cn("inline-flex min-w-0 items-center gap-1 rounded-chip hover:underline", focusRing);

function SectionHeader({ id, title, aside }: { id: string; title: string; aside?: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <h2 id={id} className="text-title-sm text-text">
        {title}
      </h2>
      {aside}
    </div>
  );
}

export default function ProjectOverviewPage() {
  const { project, refreshProject } = useProject();
  const { findProject } = useProjects();
  const listed = findProject(project.id);
  const deploymentCount = listed?.deploymentCount;

  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadOverview(project)
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [project]);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      setData(await loadOverview(project));
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setRetrying(false);
    }
  }, [project]);

  /** After a row action. The refreshed project reloads the list through the effect above. */
  const reload = useCallback(() => {
    refreshProject().catch(() => retry());
  }, [refreshProject, retry]);

  const deploymentsHref = `/project/${project.id}/deployments`;

  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_--spacing(64)]">
      <div className="flex min-w-0 flex-col">
        {error && !data ? (
          <ErrorCallout title="Couldn't load deployments" error={error} onRetry={() => void retry()} retrying={retrying} />
        ) : !data ? (
          <OverviewSkeleton />
        ) : data.recent.length === 0 ? (
          <EmptyState
            icon={Rocket}
            art={<Mascot frozen state="egg" size={56} className="-mb-2" />}
            title="No deployments yet"
            description={`Push to ${project.defaultBranch} or press Deploy above to create the first one.`}
          />
        ) : (
          <>
            <section aria-labelledby="active-heading" className="flex flex-col gap-3 pb-8">
              <SectionHeader
                id="active-heading"
                title="Active deployment"
                aside={
                  data.active && (
                    <span className="flex items-center gap-2">
                      <ButtonLink href={`${deploymentsHref}/${data.active.id}`} variant="ghost" size="sm" iconRight={ArrowRight}>
                        <span className="max-sm:hidden">View logs</span>
                        <span className="sm:hidden">Logs</span>
                      </ButtonLink>
                      <RollbackButton target={data.rollbackTarget} onRolledBack={reload} />
                    </span>
                  )
                }
              />
              {data.active ? (
                <ActiveDeployment deployment={data.active} />
              ) : (
                <NothingLive latest={data.recent[0]} projectId={project.id} activeDeploymentId={project.activeDeploymentId} />
              )}
            </section>

            <section aria-labelledby="recent-heading" className="flex flex-col gap-3 border-t border-border pt-8">
              <SectionHeader
                id="recent-heading"
                title="Recent deployments"
                aside={
                  <ButtonLink href={deploymentsHref} variant="ghost" size="sm" iconRight={ArrowRight}>
                    {deploymentCount !== undefined && deploymentCount > data.recent.length
                      ? `View all ${deploymentCount.toLocaleString("en-US")}`
                      : "View all"}
                  </ButtonLink>
                }
              />
              <ul className="divide-y divide-border overflow-hidden rounded-card border border-border">
                {data.recent.map((deployment) => (
                  <li key={deployment.id} className="relative animate-in">
                    <DeploymentRow projectId={project.id} deployment={deployment} activeDeploymentId={project.activeDeploymentId} />
                    <div className="absolute top-1/2 right-2 -translate-y-1/2">
                      <DeploymentMenu
                        projectId={project.id}
                        deployment={deployment}
                        isCurrent={deployment.id === project.activeDeploymentId}
                        onChanged={reload}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>

      <ProjectDetails project={project} deploymentCount={deploymentCount} requests24h={listed?.requests24h} />
    </div>
  );
}

function ActiveDeployment({ deployment }: { deployment: Deployment }) {
  const commit = firstLine(deployment.commitMessage);
  const hash = shortHash(deployment.commitHash);

  return (
    <Card className="flex flex-col">
      <div className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <StatusPill status={deployment.status} />
          {deployment.url ? (
            <span className="flex min-w-0 items-center gap-1">
              <a href={deployment.url} target="_blank" rel="noreferrer" className={cn(linkClasses, "font-mono text-body text-text")}>
                <span className="truncate">{stripProtocol(deployment.url)}</span>
                <ExternalLink width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <CopyButton value={deployment.url} label="Copy URL" />
            </span>
          ) : (
            <span className="text-body text-text-subtle">No public URL</span>
          )}
        </div>
        <span className="shrink-0 text-caption text-text-subtle">
          <RelativeTime date={deployment.deployedAt ?? deployment.createdAt} prefix="Deployed" />
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 border-t border-border p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Fact label="Commit">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{commit ?? <span className="text-text-subtle">No commit message</span>}</span>
            {hash && deployment.commitHash && (
              <span className="flex shrink-0 items-center">
                <span className="font-mono text-caption text-text-muted">{hash}</span>
                <CopyButton value={deployment.commitHash} label="Copy commit hash" />
              </span>
            )}
            {deployment.commitAuthor && <span className="max-w-20 shrink-0 truncate text-caption sm:max-w-40 text-text-subtle">by {deployment.commitAuthor}</span>}
          </span>
        </Fact>
        <Fact label="Branch">
          <span className="flex min-w-0 items-center gap-1">
            <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
            <span className="truncate font-mono">{deployment.branch}</span>
          </span>
        </Fact>
      </dl>

      <div className="border-t border-border p-4">
        <BuildSummary deployment={deployment} />
      </div>
    </Card>
  );
}

function NothingLive({
  latest,
  projectId,
  activeDeploymentId,
}: {
  latest: Deployment;
  projectId: string;
  activeDeploymentId: string | null;
}) {
  return (
    <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-body-strong text-text">Nothing is live</p>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-text-subtle">
          <span>Latest deployment</span>
          <span className="font-mono text-text-muted">{latest.slug}</span>
          <StatusPill status={latest.status} isCurrent={latest.id === activeDeploymentId} variant="plain" queuedSince={latest.queuedAt} />
          <RelativeTime date={latest.createdAt} />
        </p>
      </div>
      <ButtonLink href={`/project/${projectId}/deployments/${latest.id}`} variant="secondary" size="sm" className="self-start sm:self-auto">
        View deployment
      </ButtonLink>
    </Card>
  );
}

function autoDeployState(project: Project): { label: string; hint?: string } {
  if (!project.autoDeployEnabled) return { label: "Off" };
  if (!project.autoDeployReady) return { label: "Not connected", hint: "Not linked to a GitHub repository ID" };
  return { label: `On push to ${project.defaultBranch}`, hint: "Once push-to-deploy is on for this server" };
}

function ProjectDetails({
  project,
  deploymentCount,
  requests24h,
}: {
  project: Project;
  deploymentCount: number | undefined;
  requests24h: number[] | null | undefined;
}) {
  const autoDeploy = autoDeployState(project);
  const framework = frameworkLabel(project.detectedFramework);

  return (
    <aside aria-labelledby="details-heading" className="flex min-w-0 flex-col gap-3 border-t border-border pt-8 lg:border-t-0 lg:pt-0">
      <SectionHeader id="details-heading" title="Project" />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-1">
        {requests24h && (
          <Fact label="Traffic" className="col-span-2 lg:col-span-1">
            <Link href={`/project/${project.id}/metrics`} className={cn("block rounded-chip", focusRing)}>
              <RequestsSparkline hours={requests24h} />
            </Link>
          </Fact>
        )}
        <Fact label="Repository">
          <a href={project.repoUrl} target="_blank" rel="noreferrer" className={cn(linkClasses, "max-w-full text-text")}>
            <GithubIcon className="size-3.5 shrink-0 text-text-subtle" />
            <span className="truncate font-mono">{project.repoFullName ?? stripProtocol(project.repoUrl)}</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </Fact>
        <Fact label="Production branch">
          <span className="flex min-w-0 items-center gap-1">
            <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
            <span className="truncate font-mono">{project.defaultBranch}</span>
          </span>
        </Fact>
        <Fact label="Auto-deploy">
          <span className="flex flex-col">
            <span>{autoDeploy.label}</span>
            {autoDeploy.hint && (
              <Link href={`/project/${project.id}/settings`} className={cn(linkClasses, "text-caption text-text-muted")}>
                {autoDeploy.hint}
              </Link>
            )}
          </span>
        </Fact>
        <Fact label="Framework">{framework ?? <span className="text-text-subtle">Not detected</span>}</Fact>
        {deploymentCount !== undefined && <Fact label="Deployments">{pluralize(deploymentCount, "deployment")}</Fact>}
        <Fact label="Created">
          <RelativeTime date={project.createdAt} />
        </Fact>
      </dl>
    </aside>
  );
}

function OverviewSkeleton() {
  return (
    <SkeletonGroup label="Loading deployments" className="flex flex-col">
      <div className="flex flex-col gap-3 pb-8">
        <Skeleton className="h-6 w-40" />
        <div className="flex flex-col rounded-card border border-border">
          <div className="flex items-center gap-3 p-4">
            <Skeleton className="h-5 w-12 rounded-chip" />
            <Skeleton className="h-4 w-56" />
          </div>
          <div className="grid grid-cols-2 gap-6 border-t border-border p-4">
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="flex flex-col gap-1">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-6 border-t border-border p-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex flex-col gap-1">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3 border-t border-border pt-8">
        <Skeleton className="h-6 w-48" />
        <div className="divide-y divide-border rounded-card border border-border">
          {Array.from({ length: 5 }, (_, i) => (
            <DeploymentRowSkeleton key={i} />
          ))}
        </div>
      </div>
    </SkeletonGroup>
  );
}
