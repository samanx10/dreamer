"use client";

import { ExternalLink, Rocket } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { GithubIcon } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { StatusPill } from "@/components/ui/StatusPill";
import { TabNav } from "@/components/ui/Tabs";
import { focusRing } from "@/components/ui/styles";
import { createDeployment } from "@/lib/dashboard-api";
import type { Project } from "@/lib/dashboard-types";
import { getProductionUrl, useProjects } from "@/lib/projects-context";
import { cn } from "@/lib/utils";
import { isSectionActive, PROJECT_SECTIONS, projectSectionHref } from "./nav-config";

function stripProtocol(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/**
 * One compact row: project name (the page H1), status, live URL, repo and the
 * one primary action, Deploy. `summary={false}` (deployment detail, whose own
 * header is the title) keeps only the mobile section tabs.
 */
export function ProjectHeader({ project, summary = true }: { project: Project; summary?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const { findProject } = useProjects();
  const [deploying, setDeploying] = useState(false);
  const listed = findProject(project.id);
  const liveUrl = getProductionUrl(listed);
  const latest = listed?.latestDeployment;

  async function handleDeploy() {
    setDeploying(true);
    try {
      const deployment = await createDeployment(project.id);
      router.push(`/project/${project.id}/deployments/${deployment.id}`);
    } catch {
      // Reported by the mutation toast.
    } finally {
      setDeploying(false);
    }
  }

  return (
    <div className={cn("flex flex-col gap-4", !summary && "lg:hidden")}>
      {summary && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-title text-text">{project.name}</h1>
              {latest && <StatusPill status={latest.status} isCurrent={latest.id === project.activeDeploymentId || latest.status !== "RUNNING"} queuedSince={latest.createdAt} />}
            </div>
            {liveUrl ? (
              <span className="flex min-w-0 items-center gap-1 text-caption">
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={cn("inline-flex min-w-0 items-center gap-1 rounded-chip font-mono text-text-muted hover:text-text hover:underline", focusRing)}
                >
                  <span className="truncate">{stripProtocol(liveUrl)}</span>
                  <ExternalLink width={12} height={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                <CopyButton value={liveUrl} label="Copy URL" />
              </span>
            ) : (
              <span className="text-caption text-text-subtle">Nothing is live yet</span>
            )}
            <a
              href={project.repoUrl}
              target="_blank"
              rel="noreferrer"
              className={cn(
                "inline-flex min-w-0 items-center gap-1.5 rounded-chip font-mono text-caption text-text-muted hover:text-text hover:underline",
                focusRing,
              )}
            >
              <GithubIcon className="size-3.5 shrink-0" />
              <span className="truncate">{project.repoFullName ?? stripProtocol(project.repoUrl)}</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
          <Button variant="primary" icon={Rocket} loading={deploying} onClick={() => void handleDeploy()} className="self-start sm:self-auto">
            Deploy
          </Button>
        </div>
      )}

      <TabNav
        aria-label="Project sections"
        className="lg:hidden"
        items={PROJECT_SECTIONS.map((section) => ({
          href: projectSectionHref(project.id, section.segment),
          label: section.label,
          active: isSectionActive(pathname, project.id, section.segment),
        }))}
      />
    </div>
  );
}
