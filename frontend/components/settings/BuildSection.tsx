"use client";

import { useState, type FormEvent } from "react";
import { frameworkLabel } from "@/components/dashboard/deployment-display";
import { TextField } from "@/components/ui/Input";
import { updateProject } from "@/lib/dashboard-api";
import type { Project } from "@/lib/dashboard-types";
import { useProject } from "@/lib/project-context";
import { RedeployCallout } from "./RedeployCallout";
import { SectionSaveBar, SettingsSection } from "./SettingsSection";

type BuildField = "installCommand" | "buildCommand" | "outputDirectory" | "rootDirectory";

const FIELDS: { key: BuildField; label: string; placeholder: string; maxLength: number }[] = [
  { key: "installCommand", label: "Install command", placeholder: "npm ci", maxLength: 500 },
  { key: "buildCommand", label: "Build command", placeholder: "npm run build", maxLength: 500 },
  { key: "outputDirectory", label: "Output directory", placeholder: "dist", maxLength: 255 },
  { key: "rootDirectory", label: "Root directory", placeholder: "./", maxLength: 255 },
];

type BuildValues = Record<BuildField, string>;

function valuesOf(project: Project): BuildValues {
  return {
    installCommand: project.installCommand ?? "",
    buildCommand: project.buildCommand ?? "",
    outputDirectory: project.outputDirectory ?? "",
    rootDirectory: project.rootDirectory ?? "",
  };
}

export function BuildSection() {
  const { project, refreshProject } = useProject();
  const [values, setValues] = useState<BuildValues>(() => valuesOf(project));
  const [saving, setSaving] = useState(false);
  const [needsRedeploy, setNeedsRedeploy] = useState(false);

  const saved = valuesOf(project);
  const dirty = FIELDS.some(({ key }) => values[key].trim() !== saved[key]);
  const framework = frameworkLabel(project.detectedFramework);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    setSaving(true);
    try {
      // Empty strings are sent on purpose: the build engine treats "" as
      // "use the framework default", so clearing a field now really clears it.
      const updated = await updateProject(project.id, {
        installCommand: values.installCommand.trim(),
        buildCommand: values.buildCommand.trim(),
        outputDirectory: values.outputDirectory.trim(),
        rootDirectory: values.rootDirectory.trim(),
      });
      setValues(valuesOf(updated));
      setNeedsRedeploy(true);
      await refreshProject().catch(() => undefined);
    } catch {
      // Reported by the mutation toast.
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="build"
      title="Build and output"
      description={
        <>
          Overrides for the build pipeline. Leave a field empty to use the framework default.
          {framework && (
            <>
              {" "}
              Detected framework: <span className="text-text">{framework}</span>.
            </>
          )}
        </>
      }
      onSubmit={handleSubmit}
      footer={<SectionSaveBar dirty={dirty} saving={saving} onDiscard={() => setValues(valuesOf(project))} />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <TextField
            key={field.key}
            label={field.label}
            mono
            autoComplete="off"
            spellCheck={false}
            placeholder={field.placeholder}
            maxLength={field.maxLength}
            value={values[field.key]}
            onChange={(event) => setValues((prev) => ({ ...prev, [field.key]: event.target.value }))}
          />
        ))}
      </div>
      {needsRedeploy && !dirty && (
        <RedeployCallout
          projectId={project.id}
          title="Build settings saved"
          onDismiss={() => setNeedsRedeploy(false)}
        >
          They apply to the next deployment. Redeploy to build with them now.
        </RedeployCallout>
      )}
    </SettingsSection>
  );
}
