"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { listProjects } from "./dashboard-api";
import type { ProjectWithLatestDeployment } from "./dashboard-types";
import { onProjectsChanged } from "./projects-events";

interface ProjectsContextValue {
  /** null until the first load finishes. */
  projects: ProjectWithLatestDeployment[] | null;
  error: unknown;
  loading: boolean;
  refresh: () => Promise<void>;
  findProject: (projectId: string) => ProjectWithLatestDeployment | undefined;
}

const ProjectsContext = createContext<ProjectsContextValue | null>(null);

/**
 * The project list, fetched once per app session (the shell, switcher and
 * palette all read it) and refreshed after mutations that change it.
 * Mounted inside RequireAuth, so a token is always available.
 */
export function ProjectsProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<ProjectWithLatestDeployment[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const data = await listProjects();
      if (requestId !== requestRef.current) return;
      setProjects(data);
      setError(null);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch; state updates happen after the request resolves
    void refresh();
    return onProjectsChanged(() => void refresh());
  }, [refresh]);

  const findProject = useCallback(
    (projectId: string) => projects?.find((project) => project.id === projectId),
    [projects],
  );

  const value = useMemo(
    () => ({ projects, error, loading, refresh, findProject }),
    [projects, error, loading, refresh, findProject],
  );

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjects(): ProjectsContextValue {
  const ctx = useContext(ProjectsContext);
  if (!ctx) throw new Error("useProjects() must be used inside app/(app)/layout.tsx's <ProjectsProvider>");
  return ctx;
}

/** The live URL for a project, when its latest deployment is the one serving traffic. */
export function getProductionUrl(project: ProjectWithLatestDeployment | undefined): string | null {
  const latest = project?.latestDeployment;
  if (!latest?.url) return null;
  if (project?.activeDeploymentId === latest.id || latest.status === "RUNNING") return latest.url;
  return null;
}
