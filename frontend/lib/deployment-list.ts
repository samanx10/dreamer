import type { Deployment } from "./dashboard-types";

export interface DeploymentPage {
  deployments: Deployment[];
  nextCursor: string | null;
}

/**
 * Puts a refetched first page over a list that may hold more pages. Rows the
 * new page covers are replaced (one that no longer matches the filters goes),
 * and older rows stay, so a live update never collapses "Load more".
 */
export function mergeFirstPage(current: DeploymentPage, first: DeploymentPage): DeploymentPage {
  const last = first.deployments[first.deployments.length - 1];
  if (!last || !first.nextCursor) return first;
  const covered = new Set(first.deployments.map((d) => d.id));
  const older = current.deployments.filter((d) => !covered.has(d.id) && d.createdAt < last.createdAt);
  if (older.length === 0) return first;
  return { deployments: [...first.deployments, ...older], nextCursor: current.nextCursor };
}
