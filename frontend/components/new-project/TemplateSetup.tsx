"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Circle, ExternalLink, KeyRound, LayoutTemplate, Rocket, X } from "lucide-react";
import { useAuth } from "@/app/providers";
import { Mascot } from "@/components/mascot/Mascot";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Callout, ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { TextField } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { Switch } from "@/components/ui/Switch";
import { ApiError } from "@/lib/api-error";
import {
  createDeployment,
  createProject,
  createRepositoryFromTemplate,
  detectBuildConfig,
  listTemplates,
} from "@/lib/dashboard-api";
import type { DetectedBuildConfig, GithubRepoSummary, Project, Template } from "@/lib/dashboard-types";
import { GIT_SETTINGS_HREF } from "@/lib/git-settings";
import { MONTAGES } from "@/lib/mascot/montages";
import { cn } from "@/lib/utils";
import { BuildPreview, BuildPreviewSkeleton, previewOf } from "./BuildPreview";

const STEPS = ["Create the repository", "Read its build settings", "Create the project", "Start the first deployment"];
const REPO_NAME = /^[\w.-]{1,100}$/;

function BackLink() {
  return (
    <ButtonLink href="/dashboard/new" icon={ArrowLeft}>
      Back
    </ButtonLink>
  );
}

function GitSettingsLink({ label }: { label: string }) {
  return (
    <ButtonLink size="sm" icon={KeyRound} href={GIT_SETTINGS_HREF}>
      {label}
    </ButtonLink>
  );
}

function StepList({ current, failed }: { current: number; failed: boolean }) {
  return (
    <ol className="flex flex-col gap-3">
      {STEPS.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={step} aria-current={active ? "step" : undefined} className="flex items-center gap-3 text-body">
            <span aria-hidden className="flex size-4 items-center justify-center">
              {done ? (
                <Check width={16} height={16} strokeWidth={2} className="text-success" />
              ) : active && failed ? (
                <X width={16} height={16} strokeWidth={2} className="text-danger" />
              ) : active ? (
                <Spinner size={14} />
              ) : (
                <Circle width={8} height={8} className="text-text-subtle" />
              )}
            </span>
            <span className={cn(done || active ? "text-text" : "text-text-subtle", active && "text-body-strong")}>
              {step}
              {done && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Template to live URL on one page: creates the repository in the GitHub
 * account the stored token belongs to, then the project, then the first deployment. What already
 * happened is kept, so "Try again" continues instead of creating things twice.
 */
export function TemplateSetup({ templateId }: { templateId: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const [template, setTemplate] = useState<Template | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [preview, setPreview] = useState<DetectedBuildConfig | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);

  const [name, setName] = useState(`my-${templateId}`);
  const [isPrivate, setIsPrivate] = useState(true);

  const [step, setStep] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const made = useRef<{ repo?: GithubRepoSummary; build?: DetectedBuildConfig; project?: Project }>({});

  /** Set once the repository exists, so errors can say so. */
  const [createdName, setCreatedName] = useState<string>();

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    listTemplates()
      .then((templates) => {
        if (stale) return;
        const found = templates.find((candidate) => candidate.id === templateId) ?? null;
        setTemplate(found);
        setLoadError(null);
        if (!found) return;
        detectBuildConfig(found.repoFullName, found.defaultBranch, "")
          .then((detected) => !stale && setPreview(detected))
          .catch((err: unknown) => !stale && setPreviewError(err));
      })
      .catch((err: unknown) => !stale && setLoadError(err));
    return () => {
      stale = true;
    };
  }, [templateId, attempt]);

  const trimmedName = name.trim();
  const nameError = trimmedName && !REPO_NAME.test(trimmedName) ? "Use letters, numbers, hyphens, underscores and dots." : undefined;

  async function run() {
    if (running) return;
    const done = made.current;
    setError(null);
    setRunning(true);
    try {
      if (!done.repo) {
        setStep(0);
        done.repo = await createRepositoryFromTemplate(templateId, { name: trimmedName, isPrivate });
        setCreatedName(done.repo.fullName);
      }

      setStep(1);
      const repo = done.repo;
      if (!done.build) {
        const build = await detectBuildConfig(repo.fullName, repo.defaultBranch, "");
        // Every template has a framework, so none found means the files aren't there yet.
        if (!build.matchedOn) throw new Error("GitHub is still copying the files. Try again in a few seconds.");
        done.build = build;
      }

      setStep(2);
      if (!done.project) {
        done.project = await createProject(
          {
            name: repo.name,
            repoUrl: `https://github.com/${repo.fullName}`,
            repositoryId: repo.repositoryId,
            defaultBranch: repo.defaultBranch,
            isPrivate: repo.isPrivate,
            installCommand: done.build.installCommand,
            buildCommand: done.build.buildCommand,
            outputDirectory: done.build.outputDirectory,
            frameworkPresetId: done.build.framework.id,
          },
          { silent: true },
        );
      }

      setStep(3);
      const deployment = await createDeployment(done.project.id, undefined, { silent: true });
      router.push(`/project/${done.project.id}/deployments/${deployment.id}?firstDeploy=1`);
    } catch (err) {
      setError(err);
      setRunning(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (trimmedName && !nameError) void run();
  }

  if (loadError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="New project from a template" />
        <ErrorCallout title="Couldn't load the template" error={loadError} onRetry={() => setAttempt((n) => n + 1)} />
        <div>
          <BackLink />
        </div>
      </div>
    );
  }

  if (template === undefined) {
    return (
      <SkeletonGroup label="Loading the template" className="flex max-w-2xl flex-col gap-6">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-32 w-full" />
      </SkeletonGroup>
    );
  }

  if (template === null) {
    return (
      <EmptyState
        icon={LayoutTemplate}
        title="This template isn't available"
        description="It may have been removed, or this server doesn't offer templates. You can still import a repository."
        action={
          <ButtonLink href="/dashboard/new" variant="primary">
            Import a repository
          </ButtonLink>
        }
      />
    );
  }

  const title = `New ${template.name} project`;

  if (!user?.hasGitToken) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={title} />
        <EmptyState
          icon={KeyRound}
          title="Add a git token first"
          description="The template becomes a repository in your own GitHub account. Save a GitHub token that may create repositories, then come back to this page."
          action={
            <ButtonLink href={GIT_SETTINGS_HREF} variant="primary" icon={KeyRound}>
              Add a git token
            </ButtonLink>
          }
          secondaryAction={<BackLink />}
        />
      </div>
    );
  }

  // Once something exists on GitHub or Dreamer the form is settled; only the steps matter.
  if (running || step > 0) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={title} description={createdName ?? trimmedName} />
        <div className="grid max-w-3xl gap-6 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-center">
          <div className="flex justify-center">
            <Mascot size={144} montage={MONTAGES.egg} frozen={!running} />
          </div>
          <div className="flex min-w-0 flex-col gap-4" aria-live="polite">
            <StepList current={step} failed={!running} />
            {Boolean(error) && (
              <SetupError error={error} repoFullName={createdName} onRetry={() => void run()} />
            )}
          </div>
        </div>
      </div>
    );
  }

  const nameTaken = error instanceof ApiError && error.code === "GITHUB_REPO_NAME_TAKEN";

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        title={title}
        description="Dreamer creates the repository in your GitHub account, then builds and deploys it."
      />
      {Boolean(error) && !nameTaken && <SetupError error={error} onRetry={() => void run()} />}

      <div className="flex flex-col gap-2">
        <TextField
          label="Repository name"
          mono
          name="repository-name"
          autoComplete="off"
          spellCheck={false}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          error={nameTaken ? "Your GitHub account already has a repository with this name." : nameError}
          helper="Created in the GitHub account the saved token belongs to."
        />
        {nameTaken && (
          <div>
            <ButtonLink size="sm" href="/dashboard/new">
              Import the existing repository
            </ButtonLink>
          </div>
        )}
      </div>

      <Switch
        label="Private repository"
        description="Only you and people you invite can see the code. The site itself is public."
        checked={isPrivate}
        onCheckedChange={setIsPrivate}
      />

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-body-strong text-text">How it builds</h2>
          <a
            href={`https://github.com/${template.repoFullName}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-control text-caption text-text-muted underline-offset-2 hover:text-text hover:underline"
          >
            View the source
            <ExternalLink width={12} height={12} strokeWidth={1.75} aria-hidden />
          </a>
        </div>
        {preview ? (
          <BuildPreview values={previewOf(preview)} />
        ) : previewError ? (
          <p className="text-body text-text-muted">Couldn&apos;t read the build settings. They are read again after the repository is created.</p>
        ) : (
          <BuildPreviewSkeleton />
        )}
      </Card>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
        <BackLink />
        <Button type="submit" variant="primary" icon={Rocket} disabled={!trimmedName || Boolean(nameError)} disabledReason="Enter a valid repository name">
          Create and deploy
        </Button>
      </div>
    </form>
  );
}

/** What went wrong, and the one thing that fixes it. */
function SetupError({
  error,
  repoFullName,
  onRetry,
}: {
  error: unknown;
  /** Set once the repository exists. */
  repoFullName?: string;
  onRetry: () => void;
}) {
  const code = error instanceof ApiError ? error.code : undefined;

  if (code === "GIT_TOKEN_REQUIRED") {
    return (
      <Callout tone="warning" title="There is no GitHub token on this server" onRetry={onRetry} retryLabel="Try again" action={<GitSettingsLink label="Add a git token" />}>
        Creating a repository needs one. Add it, then try again.
      </Callout>
    );
  }

  if (code === "GIT_TOKEN_INVALID") {
    return (
      <Callout tone="warning" title="GitHub didn't accept the saved token" onRetry={onRetry} retryLabel="Try again" action={<GitSettingsLink label="Replace the token" />}>
        It was revoked or has expired. Replace it, then try again.
      </Callout>
    );
  }

  if (code === "GITHUB_PERMISSION_REQUIRED") {
    return (
      <Callout tone="warning" title="The saved token may not create repositories" onRetry={onRetry} retryLabel="Try again" action={<GitSettingsLink label="Replace the token" />}>
        A classic token needs the <code className="font-mono text-text">repo</code> scope. A fine-grained one needs access to all
        repositories, with Administration and Contents set to read and write.
      </Callout>
    );
  }

  if (code === "GITHUB_RATE_LIMITED") {
    return (
      <Callout tone="warning" title="GitHub is limiting requests right now" onRetry={onRetry} retryLabel="Try again">
        {repoFullName ? `${repoFullName} was created and is kept. ` : ""}Wait a few minutes, then try again.
      </Callout>
    );
  }

  if (code === "TEMPLATE_NOT_FOUND") {
    return (
      <Callout
        tone="warning"
        title="This template isn't available any more"
        action={
          <ButtonLink size="sm" href="/dashboard/new">
            Import a repository
          </ButtonLink>
        }
      >
        Its repository was removed or renamed. Nothing was created.
      </Callout>
    );
  }

  if (code === "GITHUB_REPO_NOT_FOUND" && repoFullName) {
    return (
      <Callout tone="warning" title="The saved token can't see the new repository" onRetry={onRetry} retryLabel="Try again" action={<GitSettingsLink label="Check the git token" />}>
        {repoFullName} was created, but the token only has access to selected repositories. Add this one to it on GitHub, then try again.
      </Callout>
    );
  }

  return (
    <ErrorCallout title={repoFullName ? `${repoFullName} was created, but setup stopped` : "Couldn't create the repository"} error={error} onRetry={onRetry} />
  );
}
