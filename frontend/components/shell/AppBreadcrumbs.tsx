"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/ui/Breadcrumbs";
import { useProjects } from "@/lib/projects-context";
import { PROJECT_SECTIONS, projectSectionHref } from "./nav-config";
import { useShell } from "./shell-context";

const DASHBOARD_PAGES: Record<string, string> = {
  new: "New project",
  account: "Account",
  cli: "Sign in to the CLI",
  _design: "Design system",
};

/** Matches the root layout's title template ("%s | Dreamer"). */
const TITLE_SUFFIX = " | Dreamer";

/**
 * The tab title for a breadcrumb trail, most specific first so tabs stay
 * tellable apart when narrow: "Deployments · med", "tasty-lively-oxygen · med".
 * The project overview is just the project name.
 */
function documentTitleFor(items: BreadcrumbItem[], projectName: string | null): string {
  const current = items[items.length - 1];
  const page = typeof current?.label === "string" ? current.label : null;
  if (!page) return "Dreamer";
  if (!projectName || page === projectName) return page + TITLE_SUFFIX;
  return `${page} · ${projectName}${TITLE_SUFFIX}`;
}

/** Projects / {project} / Deployments / {slug}: every segment linked except the current one. */
export function AppBreadcrumbs({ className }: { className?: string }) {
  const pathname = usePathname();
  const { crumbLabels } = useShell();
  const { findProject } = useProjects();
  const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const items: BreadcrumbItem[] = [];
  let projectName: string | null = null;

  if (segments[0] === "dashboard") {
    const page = segments[1];
    if (page === "account") {
      items.push({ label: "Account", href: "/dashboard/account" });
    } else {
      items.push({ label: "Projects", href: "/dashboard" });
      if (page) items.push({ label: DASHBOARD_PAGES[page] ?? page, href: `/dashboard/${page}` });
    }
  } else if (segments[0] === "new") {
    items.push({ label: "Projects", href: "/dashboard" });
    items.push({ label: "Deploy from a link", href: pathname });
  } else if (segments[0] === "project" && segments[1]) {
    const projectId = segments[1];
    projectName = crumbLabels[projectId] ?? findProject(projectId)?.name ?? "Project";
    items.push({ label: "Projects", href: "/dashboard" });
    items.push({ key: projectId, label: projectName, href: projectSectionHref(projectId, "") });

    const section = PROJECT_SECTIONS.find((s) => s.segment && s.segment === segments[2]);
    if (section) {
      items.push({ label: section.label, href: projectSectionHref(projectId, section.segment) });
      const deploymentId = section.key === "deployments" ? segments[3] : undefined;
      if (deploymentId) {
        items.push({
          key: deploymentId,
          label: crumbLabels[deploymentId] ?? "Deployment",
          href: `${projectSectionHref(projectId, section.segment)}/${deploymentId}`,
          mono: Boolean(crumbLabels[deploymentId]),
        });
      }
    }
  }

  const title = documentTitleFor(items, projectName);
  useEffect(() => {
    document.title = title;
  }, [title, pathname]);

  return <Breadcrumbs items={items} className={className} />;
}
