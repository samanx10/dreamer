"use client";

import { LayoutGrid, List, Plus, Rocket, Search, SearchX, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ProjectCard, ProjectCardSkeleton } from "@/components/dashboard/ProjectCard";
import { ProjectTable } from "@/components/dashboard/ProjectTable";
import { Mascot } from "@/components/mascot/Mascot";
import { FirstRunChecklist, useOnboardingStatus } from "@/components/onboarding/FirstRunChecklist";
import { useAuth } from "@/app/providers";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select, type SelectOption } from "@/components/ui/Select";
import { SkeletonGroup } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { focusRing } from "@/components/ui/styles";
import { showsFirstRun } from "@/lib/first-run";
import { matchesQuery, matchesStatus, sortProjects, type ProjectSort, type ProjectStatusFilter } from "@/lib/project-list";
import { useProjects } from "@/lib/projects-context";
import { useStoredChoice } from "@/lib/use-stored-choice";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: SelectOption<ProjectStatusFilter>[] = [
  { value: "all", label: "Any status" },
  { value: "live", label: "Live" },
  { value: "building", label: "Building" },
  { value: "failed", label: "Last build failed" },
  { value: "offline", label: "Not live" },
];

const SORT_OPTIONS: SelectOption<ProjectSort>[] = [
  { value: "recent", label: "Last updated" },
  { value: "name", label: "Name" },
  { value: "status", label: "Needs attention" },
];

export default function ProjectsPage() {
  const { projects, error, loading, refresh } = useProjects();
  const [query, setQuery] = useState("");
  const [awake, setAwake] = useState(false);
  const [filter, setFilter] = useState<ProjectStatusFilter>("all");
  const [sort, setSort] = useStoredChoice<ProjectSort>("dreamer:projects-sort", ["recent", "name", "status"], "recent");
  const [view, setView] = useStoredChoice("dreamer:projects-view", ["grid", "table"] as const, "grid");

  // Skipped for anyone with a live project: they have nothing left to be walked through.
  const { user } = useAuth();
  const [firstRun, setFirstRun] = useStoredChoice(`dreamer:first-run:${user?.id ?? ""}`, ["open", "hidden"] as const, "open");
  const mayBeNew = projects !== null && firstRun === "open" && !projects.some((p) => p.activeDeploymentId);
  const { status: onboarding, settled } = useOnboardingStatus(mayBeNew);
  const checklist =
    mayBeNew && onboarding && showsFirstRun(onboarding) ? (
      <FirstRunChecklist status={onboarding} onDismiss={() => setFirstRun("hidden")} />
    ) : null;

  const sorted = useMemo(() => (projects ? sortProjects(projects, sort) : []), [projects, sort]);
  const visible = useMemo(
    () => sorted.filter((p) => matchesStatus(p, filter) && matchesQuery(p, query)),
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

      {checklist}

      {!projects || (mayBeNew && sorted.length === 0 && !settled) ? (
        <SkeletonGroup label="Loading projects" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <ProjectCardSkeleton key={i} />
          ))}
        </SkeletonGroup>
      ) : !hasProjects ? checklist ? null : (
        <EmptyState
          icon={Rocket}
          // Asleep until you reach for the button.
          art={<Mascot size={56} expression={awake ? "excite" : "somnolent"} className="-mb-2" />}
          title="Deploy your first project"
          description="Import a Git repository and Dreamer clones, builds and deploys it for you."
          action={
            <span
              onPointerEnter={() => setAwake(true)}
              onPointerLeave={() => setAwake(false)}
              onFocus={() => setAwake(true)}
              onBlur={() => setAwake(false)}
            >
              <ButtonLink href="/dashboard/new" variant="primary" icon={Plus}>
                Import a repository
              </ButtonLink>
            </span>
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
            <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:gap-3">
              <Select value={filter} onValueChange={setFilter} options={STATUS_OPTIONS} aria-label="Filter by status" className="min-w-0 flex-1 px-2.5 sm:w-40 sm:flex-none sm:px-3" />
              <Select value={sort} onValueChange={setSort} options={SORT_OPTIONS} aria-label="Sort projects" className="min-w-0 flex-1 px-2.5 sm:w-40 sm:flex-none sm:px-3" />
              <Tabs
                aria-label="Project layout"
                variant="segmented"
                value={view}
                onValueChange={setView}
                items={[
                  { value: "grid", label: <ViewLabel icon={LayoutGrid} text="Cards" /> },
                  { value: "table", label: <ViewLabel icon={List} text="Table" /> },
                ]}
                className="shrink-0 sm:ml-auto"
              />
            </div>
          </div>

          {visible.length > 0 && view === "table" ? (
            <ProjectTable projects={visible} />
          ) : visible.length > 0 ? (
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
              // Still: you are typing.
              art={<Mascot frozen size={48} expression="confus" className="-mb-2" />}
              title={query.trim() ? `No projects match “${query.trim()}”` : "No projects have this status"}
              description={
                query.trim()
                  ? "Search looks at project names, slugs and repositories."
                  : "Pick another status to see the rest."
              }
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  {filter === "all" ? "Clear search" : "Show all projects"}
                </Button>
              }
            />
          )}
        </>
      )}
    </div>
  );
}

function ViewLabel({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <>
      <Icon width={14} height={14} strokeWidth={1.75} aria-hidden />
      <span className="max-sm:sr-only">{text}</span>
    </>
  );
}

/** Fills the row beside one or two projects, so a lone card doesn't sit next to empty space. */
function NewProjectCard() {
  return (
    <Link
      href="/dashboard/new"
      className={cn(
        "group flex h-full min-h-32 flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-border p-4 text-body font-medium text-text-muted",
        "transition-colors duration-instant hover:border-border-strong hover:bg-surface-hover hover:text-text",
        focusRing,
      )}
    >
      {/* Something about to be born: the plus turns into an egg on hover. */}
      <span className="relative flex size-8 items-center justify-center">
        <Plus
          width={20}
          height={20}
          strokeWidth={1.75}
          aria-hidden
          className="transition-opacity duration-fast group-hover:opacity-0 group-focus-visible:opacity-0"
        />
        <Mascot
          frozen
          state="egg"
          size={32}
          className="absolute inset-0 opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </span>
      New project
    </Link>
  );
}
