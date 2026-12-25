"use client";

import { FilterX, Rocket } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  DeploymentFilterBar,
  EMPTY_DEPLOYMENT_FILTERS,
  hasActiveFilters,
  type DeploymentFilters,
} from "@/components/dashboard/DeploymentFilterBar";
import { DeploymentListHeader, DeploymentListRow, DeploymentListRowSkeleton } from "@/components/dashboard/DeploymentListRow";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { SkeletonGroup } from "@/components/ui/Skeleton";
import { listDeployments } from "@/lib/dashboard-api";
import type { Deployment } from "@/lib/dashboard-types";
import { mergeFirstPage } from "@/lib/deployment-list";
import { pluralize } from "@/lib/format";
import { useProject } from "@/lib/project-context";
import { useProjects } from "@/lib/projects-context";
import { useCoalesced } from "@/lib/use-coalesced";
import { affectsProject, useUserEvents } from "@/lib/user-events";

const PAGE_SIZE = 20;

function toQuery(filters: DeploymentFilters) {
  return {
    limit: PAGE_SIZE,
    branch: filters.branch.trim() || undefined,
    status: filters.status || undefined,
    environment: filters.environment || undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
  };
}

/** Branch typing settles before it refetches; every other filter applies at once. */
function useSettledFilters(filters: DeploymentFilters): DeploymentFilters {
  const [settled, setSettled] = useState(filters);
  useEffect(() => {
    const delay = filters.branch !== settled.branch ? 300 : 0;
    const id = setTimeout(() => setSettled(filters), delay);
    return () => clearTimeout(id);
  }, [filters, settled.branch]);
  return settled;
}

export default function DeploymentsListPage() {
  const { project } = useProject();
  const { findProject } = useProjects();
  const deploymentCount = findProject(project.id)?.deploymentCount;

  const [filters, setFilters] = useState<DeploymentFilters>(EMPTY_DEPLOYMENT_FILTERS);
  const query = useSettledFilters(filters);
  const [deployments, setDeployments] = useState<Deployment[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);

  useEffect(() => {
    const controller = new AbortController();
    /* eslint-disable react-hooks/set-state-in-effect -- reset before the new request */
    setDeployments(null);
    setError(null);
    setMoreError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    listDeployments(project.id, toQuery(query))
      .then((page) => {
        if (controller.signal.aborted) return;
        setDeployments(page.deployments);
        setNextCursor(page.nextCursor);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err);
      });
    return () => controller.abort();
  }, [project.id, query, reloadKey]);

  // Live updates refetch the first page in place: no skeleton, and loaded pages stay.
  const latest = useRef({ projectId: project.id, query, deployments, nextCursor, request: 0 });
  useEffect(() => {
    Object.assign(latest.current, { projectId: project.id, query, deployments, nextCursor });
  });
  const refreshInPlace = useCoalesced(() => {
    // Still on its first load, which may have read the list before this change.
    if (!deployments) return setReloadKey((k) => k + 1);
    const request = ++latest.current.request;
    listDeployments(project.id, toQuery(query))
      .then((first) => {
        const now = latest.current;
        if (request !== now.request || now.projectId !== project.id || now.query !== query || !now.deployments) return;
        const next = mergeFirstPage({ deployments: now.deployments, nextCursor: now.nextCursor }, first);
        setDeployments(next.deployments);
        setNextCursor(next.nextCursor);
      })
      .catch(() => {
        // The list on screen is still right as of its last load; the next event tries again.
      });
  });
  useUserEvents((event) => {
    if (affectsProject(event, project.id)) refreshInPlace();
  });

  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await listDeployments(project.id, { ...toQuery(query), cursor: nextCursor });
      setDeployments((prev) => [...(prev ?? []), ...page.deployments.filter((d) => !prev?.some((p) => p.id === d.id))]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setMoreError(err);
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, project.id, query]);

  const replaceDeployment = useCallback((updated: Deployment) => {
    setDeployments((prev) => prev?.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)) ?? prev);
  }, []);

  const filtered = hasActiveFilters(filters);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        level={2}
        title="Deployments"
        description={
          deploymentCount !== undefined && deploymentCount > 0
            ? `${pluralize(deploymentCount, "deployment")}, newest first.`
            : undefined
        }
      />

      <DeploymentFilterBar filters={filters} onChange={setFilters} />

      {error ? (
        <ErrorCallout title="Couldn't load deployments" error={error} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : !deployments ? (
        <SkeletonGroup label="Loading deployments" className="overflow-hidden rounded-card border border-border">
          <DeploymentListHeader />
          <div className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, i) => (
              <DeploymentListRowSkeleton key={i} />
            ))}
          </div>
        </SkeletonGroup>
      ) : deployments.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={FilterX}
            title="No deployments match these filters"
            description="Try another branch, status or date range."
            action={
              <Button variant="secondary" onClick={() => setFilters(EMPTY_DEPLOYMENT_FILTERS)}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Rocket}
            title="No deployments yet"
            description={`Push to ${project.defaultBranch} or press Deploy above to create one.`}
          />
        )
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-card border border-border">
            <DeploymentListHeader />
            <ul className="divide-y divide-border">
              {deployments.map((deployment) => (
                <li key={deployment.id} className="animate-in">
                  <DeploymentListRow
                    projectId={project.id}
                    deployment={deployment}
                    activeDeploymentId={project.activeDeploymentId}
                    onChanged={replaceDeployment}
                  />
                </li>
              ))}
            </ul>
          </div>

          {moreError ? (
            <ErrorCallout title="Couldn't load more deployments" error={moreError} onRetry={() => void loadMore()} retrying={loadingMore} />
          ) : nextCursor ? (
            <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()} className="self-center">
              Load more
            </Button>
          ) : deployments.length > PAGE_SIZE ? (
            <p className="text-center text-caption text-text-subtle tabular">
              Showing all {pluralize(deployments.length, "deployment")}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
