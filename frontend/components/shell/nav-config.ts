import { Activity, Bell, Globe, KeyRound, LayoutDashboard, Rocket, ScrollText, Settings, type LucideIcon } from "lucide-react";

export interface ProjectSection {
  key: "overview" | "deployments" | "metrics" | "logs" | "env" | "domains" | "notifications" | "settings";
  label: string;
  /** Path segment after /project/[id]; "" for the overview. */
  segment: string;
  icon: LucideIcon;
  /** Second key of the G sequence (G then O, ...). */
  shortcut?: string;
}

export const PROJECT_SECTIONS: ProjectSection[] = [
  { key: "overview", label: "Overview", segment: "", icon: LayoutDashboard, shortcut: "O" },
  { key: "deployments", label: "Deployments", segment: "deployments", icon: Rocket, shortcut: "D" },
  { key: "metrics", label: "Metrics", segment: "metrics", icon: Activity, shortcut: "M" },
  { key: "logs", label: "Runtime logs", segment: "logs", icon: ScrollText, shortcut: "L" },
  { key: "env", label: "Environment", segment: "env", icon: KeyRound, shortcut: "E" },
  { key: "domains", label: "Domains", segment: "domains", icon: Globe },
  { key: "notifications", label: "Notifications", segment: "notifications", icon: Bell, shortcut: "N" },
  { key: "settings", label: "Settings", segment: "settings", icon: Settings, shortcut: "S" },
];

export function projectSectionHref(projectId: string, segment: string): string {
  return segment ? `/project/${projectId}/${segment}` : `/project/${projectId}`;
}

export function getProjectIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/project\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function getDeploymentIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/project\/[^/]+\/deployments\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** Overview is active only on its exact path; other sections own their subtree. */
export function isSectionActive(pathname: string, projectId: string, segment: string): boolean {
  const href = projectSectionHref(projectId, segment);
  if (!segment) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export const DOCS_HREF = "/docs";
