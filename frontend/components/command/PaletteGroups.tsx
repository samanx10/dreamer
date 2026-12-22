"use client";

import {
  Check,
  Copy,
  ExternalLink,
  LayoutGrid,
  LogOut,
  Monitor,
  Moon,
  PanelLeft,
  Plus,
  Rocket,
  ScrollText,
  Sun,
  UserRound,
} from "lucide-react";
import { StatusLight } from "@/components/ui/StatusPill";
import { PROJECT_SECTIONS, projectSectionHref } from "@/components/shell/nav-config";
import { getDeploymentStatusMeta } from "@/lib/deployment-status";
import type { ProjectWithLatestDeployment } from "@/lib/dashboard-types";
import { getProductionUrl } from "@/lib/projects-context";
import { useModKey } from "@/lib/keyboard";
import { THEME_OPTIONS, type ThemePreference } from "@/lib/theme";
import { PaletteGroup, PaletteItem } from "./PaletteItem";

function ProjectLight({ project }: { project: ProjectWithLatestDeployment }) {
  const latest = project.latestDeployment;
  if (!latest) return <StatusLight tone="neutral" kind="hollow" />;
  const meta = getDeploymentStatusMeta(latest.status);
  return <StatusLight tone={meta.lightTone ?? meta.tone} kind={meta.light} />;
}

export function ProjectsGroup({
  heading,
  projects,
  onOpen,
}: {
  heading: string;
  projects: ProjectWithLatestDeployment[];
  onOpen: (project: ProjectWithLatestDeployment) => void;
}) {
  if (projects.length === 0) return null;
  return (
    <PaletteGroup heading={heading}>
      {projects.map((project) => (
        <PaletteItem
          key={project.id}
          value={`project:${project.id}`}
          keywords={[project.name, project.slug]}
          leading={<ProjectLight project={project} />}
          label={project.name}
          detail={<span className="font-mono">{project.slug}</span>}
          onSelect={() => onOpen(project)}
        />
      ))}
    </PaletteGroup>
  );
}

const THEME_ICONS: Record<ThemePreference, typeof Moon> = { dark: Moon, light: Sun, system: Monitor };

export interface ActionsGroupProps {
  project: ProjectWithLatestDeployment | undefined;
  copied: boolean;
  themePreference: ThemePreference;
  onDeploy: (project: ProjectWithLatestDeployment) => void;
  onNavigate: (href: string) => void;
  onCopyUrl: (url: string) => void;
  onOpenLive: (url: string) => void;
  onTheme: (preference: ThemePreference) => void;
  onToggleSidebar: () => void;
  onSignOut: () => void;
}

export function ActionsGroup({
  project,
  copied,
  themePreference,
  onDeploy,
  onNavigate,
  onCopyUrl,
  onOpenLive,
  onTheme,
  onToggleSidebar,
  onSignOut,
}: ActionsGroupProps) {
  const mod = useModKey();
  const latest = project?.latestDeployment;
  const liveUrl = getProductionUrl(project);
  const nothingLive = "Nothing is live yet";

  return (
    <PaletteGroup heading="Actions">
      {project && (
        <>
          <PaletteItem
            value="action:deploy"
            keywords={[`Deploy ${project.name}`, "ship", "redeploy", "build"]}
            icon={Rocket}
            label={`Deploy ${project.name}`}
            detail={project.defaultBranch}
            onSelect={() => onDeploy(project)}
          />
          <PaletteItem
            value="action:latest-logs"
            keywords={["Open latest deployment logs", "build output"]}
            icon={ScrollText}
            label="Open latest deployment logs"
            detail={latest ? <span className="font-mono">{latest.slug}</span> : "No deployments yet"}
            disabled={!latest}
            onSelect={() => latest && onNavigate(`/project/${project.id}/deployments/${latest.id}`)}
          />
          <PaletteItem
            value="action:copy-url"
            keywords={["Copy production URL", "link"]}
            icon={copied ? Check : Copy}
            label={copied ? "Copied" : "Copy production URL"}
            detail={liveUrl ? liveUrl.replace(/^https?:\/\//, "") : nothingLive}
            disabled={!liveUrl}
            onSelect={() => liveUrl && onCopyUrl(liveUrl)}
          />
          <PaletteItem
            value="action:open-live"
            keywords={["Open live site", "visit"]}
            icon={ExternalLink}
            label="Open live site"
            detail={liveUrl ? undefined : nothingLive}
            disabled={!liveUrl}
            onSelect={() => liveUrl && onOpenLive(liveUrl)}
          />
        </>
      )}
      <PaletteItem
        value="action:new-project"
        keywords={["New project", "import repository", "create"]}
        icon={Plus}
        label="New project"
        shortcut={["N"]}
        onSelect={() => onNavigate("/dashboard/new")}
      />
      {THEME_OPTIONS.map((option) => (
        <PaletteItem
          key={option.value}
          value={`action:theme-${option.value}`}
          keywords={[`Use ${option.label.toLowerCase()} theme`, "theme", "appearance", option.label]}
          icon={THEME_ICONS[option.value]}
          label={`Use ${option.label.toLowerCase()} theme`}
          detail={option.value === themePreference ? "Current" : undefined}
          onSelect={() => onTheme(option.value)}
        />
      ))}
      <PaletteItem
        value="action:toggle-sidebar"
        keywords={["Toggle sidebar", "collapse", "expand", "hide", "show", "navigation"]}
        icon={PanelLeft}
        label="Toggle sidebar"
        shortcut={[mod, "B"]}
        onSelect={onToggleSidebar}
      />
      <PaletteItem
        value="action:account"
        keywords={["Go to account", "password", "sessions", "GitHub"]}
        icon={UserRound}
        label="Go to account"
        onSelect={() => onNavigate("/dashboard/account")}
      />
      <PaletteItem value="action:sign-out" keywords={["Sign out", "log out"]} icon={LogOut} label="Sign out" onSelect={onSignOut} />
    </PaletteGroup>
  );
}

export function NavigationGroup({ projectId, onNavigate }: { projectId: string | null; onNavigate: (href: string) => void }) {
  return (
    <PaletteGroup heading="Navigation">
      <PaletteItem
        value="nav:projects"
        keywords={["Projects", "all projects", "dashboard"]}
        icon={LayoutGrid}
        label="Projects"
        shortcut={["G", "P"]}
        shortcutSequence
        onSelect={() => onNavigate("/dashboard")}
      />
      {projectId &&
        PROJECT_SECTIONS.map((section) => (
          <PaletteItem
            key={section.key}
            value={`nav:${section.key}`}
            keywords={[section.label, `go to ${section.label}`]}
            icon={section.icon}
            label={section.label}
            shortcut={section.shortcut ? ["G", section.shortcut] : undefined}
            shortcutSequence
            onSelect={() => onNavigate(projectSectionHref(projectId, section.segment))}
          />
        ))}
    </PaletteGroup>
  );
}
