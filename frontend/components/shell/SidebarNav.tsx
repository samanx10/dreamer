"use client";

import { LayoutGrid, PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconButton } from "@/components/ui/IconButton";
import { focusRing } from "@/components/ui/styles";
import { useModKey } from "@/lib/keyboard";
import { useProjects } from "@/lib/projects-context";
import { setSidebarCollapsed } from "@/lib/sidebar";
import { cn } from "@/lib/utils";
import { AccountMenu } from "./AccountMenu";
import { Logo } from "./Logo";
import { getProjectIdFromPath, isSectionActive, PROJECT_SECTIONS, projectSectionHref } from "./nav-config";
import { NavGroup, NavLink } from "./NavItem";
import { ProjectSwitcher } from "./ProjectSwitcher";

/**
 * The navigation shared by the desktop sidebar and the mobile sheet.
 * `collapsed` only affects the desktop sidebar (icons plus tooltips).
 */
export function SidebarNav({ collapsed, showCollapseToggle }: { collapsed: boolean; showCollapseToggle: boolean }) {
  const pathname = usePathname();
  const projectId = getProjectIdFromPath(pathname);
  const { findProject } = useProjects();
  const projectName = projectId ? findProject(projectId)?.name : undefined;
  const mod = useModKey();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3 collapsed:justify-center collapsed:px-0">
        <Link
          href="/dashboard"
          aria-label="Dreamer, all projects"
          className={cn("flex min-w-0 items-center gap-2 rounded-control", focusRing)}
        >
          <Logo />
          <span className="truncate text-body-strong text-text collapsed:hidden">Dreamer</span>
        </Link>
      </div>

      <div className="px-2 pb-2">
        <ProjectSwitcher currentProjectId={projectId} collapsed={collapsed} />
      </div>

      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-2">
        <NavGroup>
          <NavLink
            href="/dashboard"
            icon={LayoutGrid}
            label="Projects"
            shortcut={["G", "P"]}
            active={pathname === "/dashboard"}
            collapsed={collapsed}
          />
          <NavLink
            href="/dashboard/new"
            icon={Plus}
            label="New project"
            shortcut={["N"]}
            active={pathname === "/dashboard/new"}
            collapsed={collapsed}
          />
        </NavGroup>

        {projectId && (
          <NavGroup label={projectName ?? "Project"}>
            {PROJECT_SECTIONS.map((section) => (
              <NavLink
                key={section.key}
                href={projectSectionHref(projectId, section.segment)}
                icon={section.icon}
                label={section.label}
                shortcut={section.shortcut ? ["G", section.shortcut] : undefined}
                active={isSectionActive(pathname, projectId, section.segment)}
                collapsed={collapsed}
              />
            ))}
          </NavGroup>
        )}
      </nav>

      {/* Docs, feedback and theme live in the account menu so the project nav fits at laptop height. */}
      <div className="flex shrink-0 items-center gap-1 border-t border-border p-2 collapsed:flex-col">
        <div className="min-w-0 flex-1 collapsed:w-full">
          <AccountMenu collapsed={collapsed} />
        </div>
        {showCollapseToggle && (
          <IconButton
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            shortcut={[mod, "B"]}
            aria-keyshortcuts="Meta+B Control+B"
            size="sm"
            tooltipSide="right"
            aria-expanded={!collapsed}
            onClick={() => setSidebarCollapsed(!collapsed)}
          />
        )}
      </div>
    </div>
  );
}
