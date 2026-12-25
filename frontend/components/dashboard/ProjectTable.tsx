import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { StatusPill } from "@/components/ui/StatusPill";
import { focusRingInset } from "@/components/ui/styles";
import type { ProjectWithLatestDeployment } from "@/lib/dashboard-types";
import { getProductionUrl } from "@/lib/projects-context";
import { cn } from "@/lib/utils";
import { firstLine } from "./deployment-display";
import { LiveUrl, ProjectCardMenu } from "./ProjectCard";
import { RequestsSparkline } from "./RequestsSparkline";

const COL = {
  project: "min-w-0 flex-1 sm:w-52 sm:flex-none lg:w-72",
  status: "w-20 shrink-0",
  commit: "hidden min-w-0 flex-1 sm:block",
  traffic: "hidden w-40 shrink-0 lg:flex",
  updated: "hidden w-16 shrink-0 text-right sm:block",
};
const rowLayout = "flex min-w-0 items-center gap-3 pr-12 pl-3 sm:gap-4";

/** The dense view of the project list: the same data as the cards, one 56px row each. */
export function ProjectTable({ projects }: { projects: ProjectWithLatestDeployment[] }) {
  return (
    <div className="overflow-hidden rounded-card border border-border">
      <div aria-hidden className={cn(rowLayout, "h-8 border-b border-border-strong text-caption text-text-subtle")}>
        <span className={COL.project}>Project</span>
        <span className={COL.status}>Status</span>
        <span className={COL.commit}>Latest commit</span>
        <span className={COL.traffic}>Requests</span>
        <span className={COL.updated}>Updated</span>
      </div>
      <ul className="divide-y divide-border">
        {projects.map((project) => {
          const latest = project.latestDeployment;
          const liveUrl = getProductionUrl(project);
          const isCurrent = !project.activeDeploymentId || latest?.id === project.activeDeploymentId;
          return (
            <li key={project.id} className="relative animate-in">
              <Link
                href={`/project/${project.id}`}
                className={cn(rowLayout, "h-14 text-body transition-colors duration-instant hover:bg-surface-hover", focusRingInset)}
              >
                <span className={cn(COL.project, "flex items-center gap-3")}>
                  <Avatar name={project.name} shape="square" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body-strong text-text">{project.name}</span>
                    {liveUrl ? (
                      <LiveUrl url={liveUrl} older={Boolean(latest) && !isCurrent} />
                    ) : (
                      <span className="truncate text-caption text-text-subtle">Nothing is live</span>
                    )}
                  </span>
                </span>
                <span className={cn(COL.status, "flex")}>
                  {latest ? (
                    <StatusPill
                      status={latest.status}
                      isCurrent={isCurrent}
                      queuedSince={latest.createdAt}
                    />
                  ) : (
                    <span className="text-caption text-text-subtle">None</span>
                  )}
                </span>
                <span className={COL.commit}>
                  <span className="block truncate text-text">
                    {firstLine(latest?.commitMessage) ?? <span className="text-text-subtle">{latest ? "No commit message" : "No deployments yet"}</span>}
                  </span>
                  {latest && (
                    <span className="block truncate text-caption text-text-subtle">
                      <span className="font-mono">{latest.branch}</span>
                      {latest.commitAuthor && ` by ${latest.commitAuthor}`}
                    </span>
                  )}
                </span>
                <span className={COL.traffic}>
                  {project.requests24h ? (
                    <RequestsSparkline hours={project.requests24h} className="w-full" />
                  ) : (
                    <span className="text-caption text-text-subtle">Unavailable</span>
                  )}
                </span>
                <span className={cn(COL.updated, "text-caption text-text-subtle")}>
                  <RelativeTime date={latest?.createdAt ?? project.createdAt} />
                </span>
              </Link>
              <div className="absolute top-1/2 right-2 -translate-y-1/2">
                <ProjectCardMenu project={project} liveUrl={liveUrl} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
