"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import { getDeploymentIdFromPath } from "@/components/shell/nav-config";
import { ProjectHeader } from "@/components/shell/ProjectHeader";
import { useCrumbLabel } from "@/components/shell/shell-context";
import { ErrorCallout } from "@/components/ui/Callout";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { getProject } from "@/lib/dashboard-api";
import type { Project } from "@/lib/dashboard-types";
import { ProjectProvider } from "@/lib/project-context";
import { useProjects } from "@/lib/projects-context";
import { recordRecentProject } from "@/lib/recent-projects";
import { useCoalesced } from "@/lib/use-coalesced";
import { affectsProject, useUserEvents } from "@/lib/user-events";

/**
 * Project context and header only; the shell itself lives in
 * app/(app)/layout.tsx and is not remounted when switching projects.
 * The app layout renders this only after auth resolves, so getProject()
 * always has a token.
 */
export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  // Deployment detail has its own header; the project is in the breadcrumb.
  const onDeployment = getDeploymentIdFromPath(usePathname()) !== null;
  const { findProject, refresh: refreshProjects, projects } = useProjects();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);

  const requestRef = useRef(0);
  const loadProject = useCallback(async () => {
    const request = ++requestRef.current;
    const data = await getProject(projectId);
    if (request !== requestRef.current) return; // a newer reload is on its way
    setProject(data);
    setError(null);
  }, [projectId]);

  useEffect(() => {
    const controller = new AbortController();
    getProject(projectId)
      .then((data) => {
        if (controller.signal.aborted) return;
        setProject(data);
        setError(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err);
      });
    return () => controller.abort();
  }, [projectId]);

  // A deployment changed somewhere: reload which one is live. Pages below reload with the project.
  const reloadLive = useCoalesced(() => void loadProject().catch(() => undefined));
  useUserEvents((event) => {
    if (affectsProject(event, projectId)) reloadLive();
  });

  useEffect(() => {
    if (project?.id === projectId) recordRecentProject(projectId);
  }, [project?.id, projectId]);

  // A project created in another tab (or just now) isn't in the shell's list yet.
  const missingFromList = Boolean(project && projects && !findProject(project.id));
  useEffect(() => {
    if (missingFromList) void refreshProjects();
  }, [missingFromList, refreshProjects]);

  const current = project?.id === projectId ? project : null;
  useCrumbLabel(projectId, current?.name);

  async function retry() {
    setRetrying(true);
    try {
      await loadProject();
    } catch (err) {
      setError(err);
    } finally {
      setRetrying(false);
    }
  }

  if (error && !current) {
    return <ErrorCallout title="Couldn't load this project" error={error} onRetry={() => void retry()} retrying={retrying} />;
  }

  if (!current) {
    return (
      <SkeletonGroup label="Loading project" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-64 w-full rounded-card" />
      </SkeletonGroup>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ProjectHeader project={current} summary={!onDeployment} />
      <ProjectProvider project={current} refreshProject={loadProject}>
        {children}
      </ProjectProvider>
    </div>
  );
}
