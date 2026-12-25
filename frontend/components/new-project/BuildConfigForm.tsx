"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { detectBuildConfig, listFrameworkPresets, describeApiError } from "@/lib/dashboard-api";
import type { DetectedBuildConfig, FrameworkPresetId, PublicFrameworkPreset } from "@/lib/dashboard-types";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { useOppy } from "@/components/mascot/mascot-context";
import { slugPreview } from "@/lib/format";
import { BuildPreview } from "./BuildPreview";
import { NewProjectShell, ProjectSummaryCard, type ProjectSummary } from "./NewProjectShell";

export interface BuildConfigValues {
  projectName: string;
  frameworkPresetId: FrameworkPresetId;
  installCommand: string;
  buildCommand: string;
  outputDirectory: string;
}

/** Turns "my-cool-app" into a reasonable starting project name — repo names are already close to valid project slugs, so this mostly just exists to seed the field with something better than empty. project.service.ts's own slug generation handles uniqueness/sanitization server-side; this is purely a friendly starting point, not validation. */
function suggestedProjectName(repoName: string): string {
  return repoName;
}

/**
 * A single labeled field with a toggle to override the detected default —
 * matches screenshot 3's pattern exactly: the field is disabled and shows
 * the detected value as placeholder text until the toggle is flipped, at
 * which point it becomes a real editable input. This is also what keeps
 * "detected vs. user-set" an honest distinction in the submitted payload —
 * see the wizard's handleSubmit, which only sends a field's value at all
 * when its toggle is on.
 */
function OverridableField({
  label,
  placeholder,
  value,
  overridden,
  onToggle,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  overridden: boolean;
  onToggle: (next: boolean) => void;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-body-strong text-text">
          {label}
        </label>
        <Switch
          checked={overridden}
          onCheckedChange={onToggle}
          label={<span className="text-caption text-text-muted">Override</span>}
          aria-label={`Override ${label.toLowerCase()}`}
          className="gap-2"
        />
      </div>
      {/* Off: the framework default, read-only and subtle. On: an editable
          field with that default as its placeholder. */}
      <Input
        id={id}
        mono
        autoComplete="off"
        spellCheck={false}
        value={overridden ? value : placeholder}
        onChange={(e) => onChange(e.target.value)}
        disabled={!overridden}
        placeholder={placeholder}
      />
    </div>
  );
}

export function BuildConfigForm({
  repoFullName,
  repoName,
  branch,
  rootDirectory,
  summary,
  onContinue,
  onBack,
}: {
  repoFullName: string;
  repoName: string;
  branch: string;
  rootDirectory: string;
  /** Repo, branch and root directory picked so far, for the summary card. */
  summary: ProjectSummary;
  onContinue: (values: BuildConfigValues, frameworkLabel: string) => void;
  onBack: () => void;
}) {
  const [projectName, setProjectName] = useState(() => suggestedProjectName(repoName));
  const [presets, setPresets] = useState<PublicFrameworkPreset[] | null>(null);
  const [detected, setDetected] = useState<DetectedBuildConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedPresetId, setSelectedPresetId] = useState<FrameworkPresetId>("static");
  const [settingsExpanded, setSettingsExpanded] = useState(false);

  // Per-field override state — see OverridableField's docstring. All three
  // start false: the form shows detected/preset defaults as placeholders
  // until the user explicitly opts into editing one.
  const [installOverride, setInstallOverride] = useState(false);
  const [buildOverride, setBuildOverride] = useState(false);
  const [outputOverride, setOutputOverride] = useState(false);
  const [installValue, setInstallValue] = useState("");
  const [buildValue, setBuildValue] = useState("");
  const [outputValue, setOutputValue] = useState("");

  const hasLoaded = useRef(false);
  const { play } = useOppy();

  useEffect(() => {
    if (hasLoaded.current) return;
    hasLoaded.current = true;

    Promise.all([listFrameworkPresets(), detectBuildConfig(repoFullName, branch, rootDirectory)])
      .then(([fetchedPresets, detectedConfig]) => {
        setPresets(fetchedPresets);
        setDetected(detectedConfig);
        setSelectedPresetId(detectedConfig.framework.id);
        if (detectedConfig.matchedOn) play("wink");
      })
      .catch((err) => setError(describeApiError(err, "Failed to detect project configuration")))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * The currently-active defaults to show as placeholders — `detected`'s
   * own values while the dropdown still matches what was auto-detected
   * (so matchedOn-derived nuances like Next.js's static-export distinction
   * are preserved), or the plain preset table's defaults the moment the
   * user manually picks something else.
   */
  function activeDefaults() {
    if (detected && selectedPresetId === detected.framework.id) {
      return {
        installCommand: detected.installCommand,
        buildCommand: detected.buildCommand,
        outputDirectory: detected.outputDirectory,
      };
    }
    const preset = presets?.find((p) => p.id === selectedPresetId);
    return {
      installCommand: preset?.installCommand ?? "",
      buildCommand: preset?.buildCommand ?? "",
      outputDirectory: preset?.outputDirectory ?? "",
    };
  }

  const defaults = activeDefaults();
  const selectedPreset = presets?.find((p) => p.id === selectedPresetId);
  const showUnsupportedWarning =
    detected && selectedPresetId === detected.framework.id && detected.framework.requiresUnsupportedRuntime;

  // Shown in the preview and saved on the project: one object, so they can't differ.
  const build = {
    installCommand: installOverride ? installValue.trim() : defaults.installCommand,
    buildCommand: buildOverride ? buildValue.trim() : defaults.buildCommand,
    outputDirectory: outputOverride ? outputValue.trim() : defaults.outputDirectory,
  };

  function handleContinue() {
    onContinue(
      { projectName: projectName.trim(), frameworkPresetId: selectedPresetId, ...build },
      selectedPreset?.label ?? selectedPresetId,
    );
  }

  const back = (
    <Button variant="secondary" icon={ArrowLeft} onClick={onBack}>
      Back
    </Button>
  );
  const shellProps = {
    step: 1,
    title: "Configure project",
    description: "Name the project and check how it builds. Dreamer detected the defaults from the repository.",
  };

  if (loading) {
    return (
      <NewProjectShell {...shellProps} aside={<ProjectSummaryCard summary={summary} />} footer={back}>
        <SkeletonGroup label="Detecting project configuration" className="flex flex-col gap-5">
          {[0, 1].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-full" />
            </div>
          ))}
          <Skeleton className="h-11 w-full" />
        </SkeletonGroup>
      </NewProjectShell>
    );
  }

  if (error) {
    return (
      <NewProjectShell {...shellProps} aside={<ProjectSummaryCard summary={summary} />} footer={back}>
        <Callout tone="danger" title="Couldn't detect the project configuration">
          {error}
        </Callout>
      </NewProjectShell>
    );
  }

  const slug = slugPreview(projectName);

  return (
    <NewProjectShell
      {...shellProps}
      aside={
        <ProjectSummaryCard
          summary={{
            ...summary,
            projectName: projectName.trim() || undefined,
            framework: selectedPreset?.label,
          }}
        />
      }
      footer={
        <>
          {back}
          <Button
            variant="primary"
            iconRight={ArrowRight}
            onClick={handleContinue}
            disabled={!projectName.trim()}
            disabledReason="Enter a project name"
          >
            Continue
          </Button>
        </>
      }
    >
      <Field
        label="Project name"
        helper={
          <>
            Slug <span className="font-mono text-text-muted">{slug}</span>. A suffix is added if it&apos;s taken.
          </>
        }
      >
        {(control) => (
          <Input
            {...control}
            name="project-name"
            autoComplete="off"
            spellCheck={false}
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder={repoName}
          />
        )}
      </Field>

      <Field
        label="Framework preset"
        helper={
          detected?.matchedOn && selectedPresetId === detected.framework.id ? `Detected via ${detected.matchedOn}` : undefined
        }
      >
        {(control) => (
          <Select<FrameworkPresetId>
            id={control.id}
            aria-describedby={control["aria-describedby"]}
            value={selectedPresetId}
            onValueChange={(next) => {
              setSelectedPresetId(next);
              // Switching presets resets any per-field override — the
              // detected/preset defaults for the NEW preset are what should
              // show, not stale text typed for the old one.
              setInstallOverride(false);
              setBuildOverride(false);
              setOutputOverride(false);
            }}
            options={(presets ?? []).map((preset) => ({
              value: preset.id,
              label: preset.label,
              hint: detected?.framework.id === preset.id ? "Detected" : undefined,
            }))}
          />
        )}
      </Field>

      {selectedPresetId === "nextjs-ssr" && (
        <Callout tone="info" title="Use standalone output">
          Set <code className="font-mono text-text">output: &apos;standalone&apos;</code> in{" "}
          <code className="font-mono text-text">next.config.ts</code> before deploying.
        </Callout>
      )}

      {showUnsupportedWarning && (
        <Callout tone="warning" title={`${selectedPreset?.label ?? "This framework"} needs a server`}>
          It typically needs a long-running server, which Dreamer doesn&apos;t run yet. Only static builds deploy
          correctly today. If your project supports a static export mode, turn it on before deploying.
        </Callout>
      )}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <h2 className="text-body-strong text-text">Build settings</h2>
          <Button
            size="sm"
            aria-expanded={settingsExpanded}
            aria-controls="build-output-settings"
            onClick={() => setSettingsExpanded((v) => !v)}
          >
            {settingsExpanded ? "Done" : "Change"}
          </Button>
        </div>

        {!settingsExpanded && (
          <div className="border-t border-border px-4 py-4">
            <BuildPreview
              values={{
                framework: selectedPreset?.label ?? selectedPresetId,
                detectedVia: selectedPresetId === detected?.framework.id ? detected.matchedOn : null,
                ...build,
              }}
            />
          </div>
        )}

        {settingsExpanded && (
          <div id="build-output-settings" className="flex flex-col gap-4 border-t border-border px-4 py-4">
            <OverridableField
              label="Build command"
              placeholder={defaults.buildCommand || "Not required"}
              value={buildValue}
              overridden={buildOverride}
              onToggle={(next) => {
                setBuildOverride(next);
                if (next && !buildValue) setBuildValue(defaults.buildCommand);
              }}
              onChange={setBuildValue}
            />
            <OverridableField
              label="Output directory"
              placeholder={defaults.outputDirectory || "."}
              value={outputValue}
              overridden={outputOverride}
              onToggle={(next) => {
                setOutputOverride(next);
                if (next && !outputValue) setOutputValue(defaults.outputDirectory);
              }}
              onChange={setOutputValue}
            />
            <OverridableField
              label="Install command"
              placeholder={defaults.installCommand || "Not required"}
              value={installValue}
              overridden={installOverride}
              onToggle={(next) => {
                setInstallOverride(next);
                if (next && !installValue) setInstallValue(defaults.installCommand);
              }}
              onChange={setInstallValue}
            />
          </div>
        )}
      </Card>
    </NewProjectShell>
  );
}
