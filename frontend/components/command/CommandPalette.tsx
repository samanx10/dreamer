"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { OPPY_PRIORITY, useOppy } from "@/components/mascot/mascot-context";
import { OppyPaletteGroup } from "@/components/mascot/OppyPaletteGroup";
import { PaletteOppy } from "@/components/mascot/PaletteOppy";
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
  // Every open starts empty. Clearing on close instead waited for the exit
  // animation, so reopening quickly kept the old query in front of the new one.
  const [wasOpen, setWasOpen] = useState(paletteOpen);
  if (paletteOpen !== wasOpen) {
    setWasOpen(paletteOpen);
    if (paletteOpen) setSearch("");
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const projectId = getProjectIdFromPath(pathname);
  const { projects, findProject } = useProjects();
  const recentIds = useRecentProjectIds();
  const themePreference = useThemePreference();
  const { signOut } = useSignOut();
  const { copied, copy } = useCopy(600);
  const oppy = useOppy();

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
    oppy.play("travel");
    router.push(href);
  }

  return (
    <BaseDialog.Root
      open={paletteOpen}
      onOpenChange={(open) => setPaletteOpen(open)}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={cn("fixed inset-0 z-palette bg-overlay", backdropMotion)} />
        <BaseDialog.Viewport className="fixed inset-0 z-palette flex items-start justify-center px-4 pt-16 sm:pt-24">
          <BaseDialog.Popup
            // Focus now. Base UI would wait for the next frame, and until then
            // typed characters go to the page: lost, or run as its shortcuts.
            initialFocus={() => {
              inputRef.current?.focus();
              return false;
            }}
            className={cn(
              "flex w-full max-w-xl flex-col overflow-hidden rounded-dialog border border-border bg-surface-raised text-text shadow-dialog outline-hidden",
              dialogMotion,
            )}
          >
            <BaseDialog.Title className="sr-only">Command palette</BaseDialog.Title>
            <Command label="Command palette" filter={paletteFilter} className="flex min-h-0 flex-col">
              <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-3">
                <PaletteOppy search={search} />
                <Command.Input
                  ref={inputRef}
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
                    // The shell's DeployWatcher plays the launch once the API accepts it.
                    createDeployment(project.id).catch(() => oppy.play("exclaim", OPPY_PRIORITY.status));
                  }}
                  onNavigate={navigate}
                  onCopyUrl={(url) => {
                    void copy(url).then((ok) => {
                      if (!ok) return;
                      oppy.play("wink");
                      setTimeout(close, 600);
                    });
                  }}
                  onOpenLive={(url) => {
                    close();
                    oppy.play("travel");
                    window.open(url, "_blank", "noopener,noreferrer");
                  }}
                  onTheme={(preference) => {
                    setThemePreference(preference);
                    close();
                    oppy.play("wink");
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

                {/* Only when searching ("oppy", "move", "tuck"...): keeps the default list short. */}
                {querying && <OppyPaletteGroup onDone={close} />}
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
