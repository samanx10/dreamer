"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";
import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useCopy } from "@/components/ui/CopyButton";
import { Kbd } from "@/components/ui/Kbd";
import { backdropMotion, dialogMotion } from "@/components/ui/styles";
import { getProjectIdFromPath } from "@/components/shell/nav-config";
import { useShell } from "@/components/shell/shell-context";
import { useSignOut } from "@/components/shell/use-sign-out";
import { createDeployment } from "@/lib/dashboard-api";
import type { ProjectWithLatestDeployment } from "@/lib/dashboard-types";
import { useProjects } from "@/lib/projects-context";
import { useRecentProjectIds } from "@/lib/recent-projects";
import { toggleSidebarCollapsed } from "@/lib/sidebar";
import { setThemePreference, useThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { ActionsGroup, NavigationGroup, ProjectsGroup } from "./PaletteGroups";
import { paletteFilter } from "./palette-filter";

const RECENT_LIMIT = 5;

/**
 * ⌘K / Ctrl+K palette (05-screen-specs "Command palette"): recent projects,
 * actions scoped to the current project, navigation. Empty query shows
 * Recent, Actions, Navigation; typing searches every project too.
 */
export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useShell();
  const [search, setSearch] = useState("");
  const router = useRouter();
  const pathname = usePathname();
  const projectId = getProjectIdFromPath(pathname);
  const { projects, findProject } = useProjects();
  const recentIds = useRecentProjectIds();
  const themePreference = useThemePreference();
  const { signOut } = useSignOut();
  const { copied, copy } = useCopy(600);

  const currentProject = projectId ? findProject(projectId) : undefined;
  const querying = search.trim().length > 0;

  const recentProjects = useMemo(() => {
    if (!projects) return [];
    const byId = new Map(projects.map((p) => [p.id, p]));
    const recents = recentIds.map((id) => byId.get(id)).filter((p): p is ProjectWithLatestDeployment => Boolean(p));
    // First visit: fall back to the first projects so Enter still opens one.
    return (recents.length > 0 ? recents : projects).slice(0, RECENT_LIMIT);
  }, [projects, recentIds]);

  function close() {
    setPaletteOpen(false);
  }

  function navigate(href: string) {
    close();
    router.push(href);
  }

  return (
    <BaseDialog.Root
      open={paletteOpen}
      onOpenChange={(open) => setPaletteOpen(open)}
      onOpenChangeComplete={(open) => {
        if (!open) setSearch("");
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={cn("fixed inset-0 z-palette bg-overlay", backdropMotion)} />
        <BaseDialog.Viewport className="fixed inset-0 z-palette flex items-start justify-center px-4 pt-16 sm:pt-24">
          <BaseDialog.Popup
            className={cn(
              "flex w-full max-w-xl flex-col overflow-hidden rounded-dialog border border-border bg-surface-raised text-text shadow-dialog outline-hidden",
              dialogMotion,
            )}
          >
            <BaseDialog.Title className="sr-only">Command palette</BaseDialog.Title>
            <Command label="Command palette" filter={paletteFilter} className="flex min-h-0 flex-col">
              <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-3">
                <Search width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
                <Command.Input
                  value={search}
                  onValueChange={setSearch}
                  placeholder={currentProject ? `Search projects and commands in ${currentProject.name}…` : "Search projects and commands…"}
                  className="h-full min-w-0 flex-1 bg-transparent text-lead text-text outline-hidden placeholder:text-text-subtle"
                />
                <Kbd>esc</Kbd>
              </div>

              <Command.List className="max-h-96 scroll-py-1 overflow-y-auto overscroll-contain p-1">
                <Command.Empty className="px-3 py-8 text-center text-body text-text-muted">
                  No projects or commands match “{search.trim()}”.
                </Command.Empty>

                {querying ? (
                  <ProjectsGroup heading="Projects" projects={projects ?? []} onOpen={(p) => navigate(`/project/${p.id}`)} />
                ) : (
                  <ProjectsGroup
                    heading={recentIds.length > 0 ? "Recent projects" : "Projects"}
                    projects={recentProjects}
                    onOpen={(p) => navigate(`/project/${p.id}`)}
                  />
                )}

                <ActionsGroup
                  project={currentProject}
                  copied={copied}
                  themePreference={themePreference}
                  onDeploy={(project) => {
                    close();
                    createDeployment(project.id).catch(() => undefined);
                  }}
                  onNavigate={navigate}
                  onCopyUrl={(url) => {
                    void copy(url).then((ok) => {
                      if (ok) setTimeout(close, 600);
                    });
                  }}
                  onOpenLive={(url) => {
                    close();
                    window.open(url, "_blank", "noopener,noreferrer");
                  }}
                  onTheme={(preference) => {
                    setThemePreference(preference);
                    close();
                  }}
                  onToggleSidebar={() => {
                    close();
                    toggleSidebarCollapsed();
                  }}
                  onSignOut={() => {
                    close();
                    void signOut();
                  }}
                />

                <NavigationGroup projectId={projectId} onNavigate={navigate} />
              </Command.List>

              <div className="flex h-9 shrink-0 items-center gap-3 border-t border-border px-3 text-caption text-text-subtle">
                <span className="flex items-center gap-1">
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd> to navigate
                </span>
                <span aria-hidden>·</span>
                <span className="flex items-center gap-1">
                  <Kbd>↵</Kbd> to open
                </span>
                <span aria-hidden>·</span>
                <span className="flex items-center gap-1">
                  <Kbd>esc</Kbd> to close
                </span>
              </div>
            </Command>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
