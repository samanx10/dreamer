"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Button } from "@/components/ui/Button";
import { deleteProject } from "@/lib/dashboard-api";
import { useProject } from "@/lib/project-context";
import { SettingsSection } from "./SettingsSection";

export function DangerZoneSection() {
  const { project } = useProject();
  const router = useRouter();

  async function handleDelete() {
    // Throws (already toasted) on failure, which keeps the dialog open.
    await deleteProject(project.id);
    router.push("/dashboard");
  }

  return (
    <SettingsSection title="Danger zone" description="Actions here can't be undone." className="pb-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-0.5">
          <p className="text-body-strong text-text">Delete project</p>
          <p className="text-body text-text-muted">Deletes the project and takes its live deployment down immediately.</p>
        </div>
        <AlertDialog
          trigger={
            <Button variant="danger" icon={Trash2} className="shrink-0">
              Delete project
            </Button>
          }
          title={`Delete ${project.name}?`}
          description="The project is deleted and its live deployment is taken down immediately. This can't be undone."
          confirmLabel="Delete project"
          confirmText={project.name}
          onConfirm={handleDelete}
        />
      </div>
    </SettingsSection>
  );
}
