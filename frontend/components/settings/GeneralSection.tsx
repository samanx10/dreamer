"use client";

import { useState, type FormEvent } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { TextareaField, TextField } from "@/components/ui/Input";
import { updateProject } from "@/lib/dashboard-api";
import { useProject } from "@/lib/project-context";
import { SectionSaveBar, SettingsSection } from "./SettingsSection";

const DESCRIPTION_MAX = 500;

export function GeneralSection() {
  const { project, refreshProject } = useProject();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const dirty = name.trim() !== project.name || description.trim() !== (project.description ?? "");
  const nameError = name.trim() ? undefined : "Enter a project name.";

  function discard() {
    setName(project.name);
    setDescription(project.description ?? "");
    setAttempted(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (!dirty || nameError) return;
    setSaving(true);
    try {
      // An empty description is sent as "" so clearing it actually clears it.
      const saved = await updateProject(project.id, { name: name.trim(), description: description.trim() });
      setName(saved.name);
      setDescription(saved.description ?? "");
      setAttempted(false);
      await refreshProject().catch(() => undefined);
    } catch {
      // Reported by the mutation toast.
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      title="General"
      description="How the project appears in Dreamer. Renaming doesn't change its URL."
      onSubmit={handleSubmit}
      footer={<SectionSaveBar dirty={dirty} saving={saving} onDiscard={discard} />}
    >
      <TextField
        label="Project name"
        value={name}
        maxLength={255}
        onChange={(event) => setName(event.target.value)}
        error={attempted ? nameError : undefined}
      />
      <TextareaField
        label="Description"
        hint={`${description.length.toLocaleString("en-US")} / ${DESCRIPTION_MAX}`}
        rows={2}
        maxLength={DESCRIPTION_MAX}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="What this project is"
      />
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-body-strong text-text">Slug</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <span className="truncate font-mono text-body text-text-muted">{project.slug}</span>
            <CopyButton value={project.slug} label="Copy slug" />
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-body-strong text-text">Project ID</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <span className="truncate font-mono text-body text-text-muted">{project.id}</span>
            <CopyButton value={project.id} label="Copy project ID" />
          </dd>
        </div>
      </dl>
    </SettingsSection>
  );
}
