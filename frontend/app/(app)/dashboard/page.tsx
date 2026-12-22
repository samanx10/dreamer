"use client";

import { Plus, Rocket, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ProjectCard, ProjectCardSkeleton } from "@/components/dashboard/ProjectCard";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { SkeletonGroup } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { focusRing } from "@/components/ui/styles";
import type { ProjectWithLatestDeployment } from "@/lib/dashboard-types";
import { getProductionUrl, useProjects } from "@/lib/projects-context";
import { cn } from "@/lib/utils";

type ProjectFilter = "all" | "deployed";

function matches(project: ProjectWithLatestDeployment, query: string): boolean {
  if (!query) return true;
  const haystack = [project.name, project.slug, project.repoFullName ?? ""].join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

/** Most recent activity first: the project you just shipped is the one you came back for. */
function byRecentActivity(a: ProjectWithLatestDeployment, b: ProjectWithLatestDeployment): number {
  const at = (p: ProjectWithLatestDeployment) => new Date(p.latestDeployment?.createdAt ?? p.createdAt).getTime();
  return at(b) - at(a);
}

export default function ProjectsPage() {
  const { projects, error, loading, refresh } = useProjects();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("all");

  const sorted = useMemo(() => (projects ? [...projects].sort(byRecentActivity) : []), [projects]);
  const deployedCount = useMemo(() => sorted.filter((p) => getProductionUrl(p)).length, [sorted]);
  const visible = useMemo(
    () => sorted.filter((p) => (filter === "all" || getProductionUrl(p)) && matches(p, query.trim())),
    [sorted, filter, query],
  );
  const showNewCard = sorted.length <= 2 && visible.length > 0;

  const newProject = (
    <ButtonLink href="/dashboard/new" variant="primary" icon={Plus}>
      New project
    </ButtonLink>
  );

  function clearFilters() {
    setQuery("");
    setFilter("all");
  }

  // First load failed: nothing to show but the error.
  if (!projects && error) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Projects" actions={newProject} />
        <ErrorCallout title="Couldn't load your projects" error={error} onRetry={() => void refresh()} retrying={loading} />
      </div>
    );
  }

  const hasProjects = sorted.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={
          <>
            Projects
            {hasProjects && <span className="ml-2 font-normal text-text-subtle tabular">{sorted.length}</span>}
          </>
        }
        actions={newProject}
      />

      {projects && error ? (
        <ErrorCallout title="Couldn't refresh your projects" error={error} onRetry={() => void refresh()} retrying={loading} />
      ) : null}

      {!projects ? (
        <SkeletonGroup label="Loading projects" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <ProjectCardSkeleton key={i} />
          ))}
        </SkeletonGroup>
      ) : !hasProjects ? (
        <EmptyState
          icon={Rocket}
          title="Deploy your first project"
          description="Import a Git repository and Dreamer clones, builds and deploys it for you."
          action={
            <ButtonLink href="/dashboard/new" variant="primary" icon={Plus}>
              Import a repository
            </ButtonLink>
          }
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search
                width={14}
                height={14}
                strokeWidth={1.75}
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-subtle"
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query) {
                    e.stopPropagation();
                    setQuery("");
                  }
                }}
                placeholder="Search projects"
                aria-label="Search projects by name, slug or repository"
                className="pl-8"
              />
            </div>
            <Tabs
              aria-label="Filter projects"
              variant="segmented"
              value={filter}
              onValueChange={setFilter}
              items={[
                { value: "all", label: "All", count: sorted.length },
                { value: "deployed", label: "Deployed", count: deployedCount },
              ]}
              className="self-start sm:self-auto"
            />
          </div>

          {visible.length > 0 ? (
            // auto-fit: one or two projects share a narrower row instead of sitting in a third of the width.
            <ul
              className={cn(
                "grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3",
                visible.length + (showNewCard ? 1 : 0) < 3 && "max-w-3xl",
              )}
            >
              {visible.map((project) => (
                <li key={project.id} className="min-w-0">
                  <ProjectCard project={project} />
                </li>
              ))}
              {showNewCard && (
                <li className="min-w-0">
                  <NewProjectCard />
                </li>
              )}
            </ul>
          ) : (
            <EmptyState
              icon={SearchX}
              title={query.trim() ? `No projects match “${query.trim()}”` : "Nothing is deployed yet"}
              description={
                query.trim()
                  ? "Search looks at project names, slugs and repositories."
                  : "Projects show up here once a deployment is live."
              }
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  {query.trim() ? "Clear search" : "Show all projects"}
                </Button>
              }
            />
          )}
        </>
      )}
    </div>
  );
}

/** Fills the row beside one or two projects, so a lone card doesn't sit next to empty space. */
function NewProjectCard() {
  return (
    <Link
      href="/dashboard/new"
      className={cn(
        "flex h-full min-h-32 flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-border p-4 text-body font-medium text-text-muted",
        "transition-colors duration-instant hover:border-border-strong hover:bg-surface-hover hover:text-text",
        focusRing,
      )}
    >
      <Plus width={20} height={20} strokeWidth={1.75} aria-hidden />
      New project
    </Link>
  );
}
