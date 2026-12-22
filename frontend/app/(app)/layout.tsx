import { RequireAuth } from "../require-auth";
import { AppBootScreen } from "@/components/shell/AppBootScreen";
import { AppShell } from "@/components/shell/AppShell";
import { AppThemeScope } from "@/components/shell/AppThemeScope";
import { ProjectsProvider } from "@/lib/projects-context";

/**
 * One layout for /dashboard/* and /project/*: the shell, project list,
 * command palette and shortcuts mount once and persist across navigation.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppThemeScope>
      <RequireAuth fallback={<AppBootScreen />}>
        <ProjectsProvider>
          <AppShell>{children}</AppShell>
        </ProjectsProvider>
      </RequireAuth>
    </AppThemeScope>
  );
}
