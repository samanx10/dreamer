import type { ProjectWithLatestDeployment } from "./dashboard-types";
import { isDeploymentInProgress, stuckQueuedForMs } from "./deployment-status";

export type ProjectSort = "recent" | "name" | "status";
export type ProjectStatusFilter = "all" | "live" | "building" | "failed" | "offline";

/** The URL serving traffic. Older APIs don't send productionUrl, so fall back to the latest deployment. */
export function productionUrlOf(project: ProjectWithLatestDeployment | undefined): string | null {
  if (!project) return null;
  if (project.productionUrl !== undefined) return project.productionUrl;
  const latest = project.latestDeployment;
  if (!latest?.url) return null;
  return project.activeDeploymentId === latest.id || latest.status === "RUNNING" ? latest.url : null;
}

const isStuck = (p: ProjectWithLatestDeployment) =>
  Boolean(p.latestDeployment && stuckQueuedForMs(p.latestDeployment.status, p.latestDeployment.createdAt) !== null);
const isBuilding = (p: ProjectWithLatestDeployment) =>
  Boolean(p.latestDeployment && isDeploymentInProgress(p.latestDeployment.status)) && !isStuck(p);
const isFailed = (p: ProjectWithLatestDeployment) => p.latestDeployment?.status === "FAILED" || p.latestDeployment?.status === "ERROR";

/** A project can match more than one: a live site whose newest build failed is both live and failed. */
export function matchesStatus(project: ProjectWithLatestDeployment, filter: ProjectStatusFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "live":
      return productionUrlOf(project) !== null;
    case "building":
      return isBuilding(project);
    case "failed":
      return isFailed(project);
    case "offline":
      return productionUrlOf(project) === null;
  }
}

export function matchesQuery(project: ProjectWithLatestDeployment, query: string): boolean {
  const haystack = [project.name, project.slug, project.repoFullName ?? ""].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

const activityAt = (p: ProjectWithLatestDeployment) => new Date(p.latestDeployment?.createdAt ?? p.createdAt).getTime();
/** What needs attention first: failed or stuck, building, live, then everything else. */
const statusRank = (p: ProjectWithLatestDeployment) => (isFailed(p) || isStuck(p) ? 0 : isBuilding(p) ? 1 : productionUrlOf(p) ? 2 : 3);

export function sortProjects(projects: ProjectWithLatestDeployment[], sort: ProjectSort): ProjectWithLatestDeployment[] {
  const recent = (a: ProjectWithLatestDeployment, b: ProjectWithLatestDeployment) => activityAt(b) - activityAt(a);
  return [...projects].sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || recent(a, b);
    if (sort === "status") return statusRank(a) - statusRank(b) || recent(a, b);
    return recent(a, b);
  });
}
