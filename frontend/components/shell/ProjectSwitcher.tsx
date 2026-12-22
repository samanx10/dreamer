"use client";

import { ChevronsUpDown, LayoutGrid, Plus, RotateCw } from "lucide-react";
import { Menu, MenuGroup, MenuItem, MenuLinkItem, MenuSeparator } from "@/components/ui/Menu";
import { StatusLight } from "@/components/ui/StatusPill";
import { focusRing } from "@/components/ui/styles";
import { getDeploymentStatusMeta } from "@/lib/deployment-status";
import type { ProjectWithLatestDeployment } from "@/lib/dashboard-types";
import { useProjects } from "@/lib/projects-context";
import { cn } from "@/lib/utils";

function ProjectLight({ project }: { project: ProjectWithLatestDeployment }) {
  const latest = project.latestDeployment;
  if (!latest) return <StatusLight tone="neutral" kind="hollow" />;
  const meta = getDeploymentStatusMeta(latest.status);
  return <StatusLight tone={meta.lightTone ?? meta.tone} kind={meta.light} />;
}

function statusLabel(project: ProjectWithLatestDeployment): string {
  return project.latestDeployment ? getDeploymentStatusMeta(project.latestDeployment.status).label : "No deployments";
}

/**
 * Current project (or "All projects") with a menu of every project and its
 * status light. Real links inside, so Cmd-click works.
 */
export function ProjectSwitcher({ currentProjectId, collapsed }: { currentProjectId: string | null; collapsed: boolean }) {
  const { projects, error, loading, refresh, findProject } = useProjects();
  const current = currentProjectId ? findProject(currentProjectId) : undefined;
  const label = currentProjectId ? (current?.name ?? "Loading project…") : "All projects";

  const trigger = (
    <button
      type="button"
      aria-label={`Switch project. Current: ${label}`}
      className={cn(
        "flex h-9 w-full min-w-0 items-center gap-2 rounded-control border border-border bg-bg px-2 text-left text-body text-text",
        "transition-colors duration-instant hover:border-border-strong data-popup-open:border-border-strong",
        "collapsed:justify-center collapsed:border-transparent collapsed:bg-transparent collapsed:px-0",
        focusRing,
      )}
    >
      {current ? (
        <ProjectLight project={current} />
      ) : (
        <LayoutGrid width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
      )}
      <span className="min-w-0 flex-1 truncate font-medium collapsed:sr-only">{label}</span>
      <ChevronsUpDown width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle collapsed:hidden" />
    </button>
  );

  return (
    <Menu
      side={collapsed ? "right" : "bottom"}
      align="start"
      className="w-72"
      trigger={trigger}
      triggerTooltip={{ content: label, side: "right", disabled: !collapsed }}
    >
      <MenuLinkItem href="/dashboard" icon={LayoutGrid} current={!currentProjectId}>
        All projects
      </MenuLinkItem>
      <MenuSeparator />
      <MenuGroup label={projects ? `Projects · ${projects.length.toLocaleString("en-US")}` : "Projects"}>
        {projects === null && !error && (
          <MenuItem disabled closeOnClick={false}>
            Loading projects…
          </MenuItem>
        )}
        {error !== null && projects === null ? (
          <MenuItem icon={RotateCw} closeOnClick={false} disabled={loading} onClick={() => void refresh()}>
            Couldn&apos;t load projects. Retry
          </MenuItem>
        ) : null}
        {projects?.length === 0 && (
          <MenuItem disabled closeOnClick={false}>
            No projects yet
          </MenuItem>
        )}
        {projects?.map((project) => (
          <MenuLinkItem
            key={project.id}
            href={`/project/${project.id}`}
            current={project.id === currentProjectId}
            leading={<ProjectLight project={project} />}
            hint={<span className="sr-only">{statusLabel(project)}</span>}
          >
            {project.name}
          </MenuLinkItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
      <MenuLinkItem href="/dashboard/new" icon={Plus} shortcut={["N"]}>
        New project
      </MenuLinkItem>
    </Menu>
  );
}
