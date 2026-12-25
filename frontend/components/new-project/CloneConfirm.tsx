"use client";

import { useEffect, useState } from "react";
import { ArrowRight, ExternalLink, FolderTree, GitBranch, Link2Off, Lock } from "lucide-react";
import { useAuth } from "@/app/providers";
import { ButtonLink, Button } from "@/components/ui/Button";
import { Callout, ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { ApiError } from "@/lib/api-error";
import { detectBuildConfig, getGithubRepo } from "@/lib/dashboard-api";
import type { DetectedBuildConfig, GithubRepoSummary } from "@/lib/dashboard-types";
import { GIT_SETTINGS_HREF } from "@/lib/git-settings";
import { BuildPreview, BuildPreviewSkeleton, previewOf } from "./BuildPreview";
import { NewProjectWizard } from "./NewProjectWizard";
import { RootDirectoryPicker } from "./RootDirectoryPicker";

const TITLE = "Deploy from a link";

/** The ?repo= in the link was missing or isn't a GitHub repository. */
export function InvalidCloneLink() {
  return (
    <EmptyState
      icon={Link2Off}
      title="This link doesn't name a GitHub repository"
      description="Dreamer only accepts links to a repository on github.com. You can still import one yourself."
      action={
        <ButtonLink href="/dashboard/new" variant="primary">
          Import a repository
        </ButtonLink>
      }
    />
  );
}

/**
 * Where a "Deploy with Dreamer" button lands. It only reads and shows what the
 * link points at; the wizard starts when the user says so, and nothing is
 * created before its last step.
 */
export function CloneConfirm({ repoFullName }: { repoFullName: string }) {
  const { user } = useAuth();
  const [repo, setRepo] = useState<GithubRepoSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [build, setBuild] = useState<DetectedBuildConfig | null>(null);
  const [buildError, setBuildError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<{ rootDirectory: string; branch: string } | null>(null);

  useEffect(() => {
    let stale = false;
    getGithubRepo(repoFullName)
      .then((found) => {
        if (stale) return;
        setRepo(found);
        setError(null);
        detectBuildConfig(found.fullName, found.defaultBranch, "")
          .then((detected) => !stale && setBuild(detected))
          .catch((err: unknown) => !stale && setBuildError(err));
      })
      .catch((err: unknown) => !stale && setError(err));
    return () => {
      stale = true;
    };
  }, [repoFullName, attempt]);

  if (repo && chosen) {
    return <NewProjectWizard initial={{ repo, ...chosen }} onExit={() => setChosen(null)} />;
  }

  const shownName = repo?.fullName ?? repoFullName;
  const missing = error instanceof ApiError && error.code === "GITHUB_REPO_NOT_FOUND";

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader title={TITLE} description="A link asked Dreamer to deploy this repository. Nothing is created until you confirm." />

      <Card className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-1">
          <p className="text-caption text-text-subtle">Repository</p>
          <h2 className="break-all font-mono text-title-sm text-text">
            <span className="text-text-muted">github.com/</span>
            {shownName}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-text-muted">
            {repo && (
              <span className="inline-flex items-center gap-1">
                <GitBranch width={12} height={12} strokeWidth={1.75} aria-hidden />
                {repo.defaultBranch}
              </span>
            )}
            {repo?.isPrivate && (
              <span className="inline-flex items-center gap-1">
                <Lock width={12} height={12} strokeWidth={1.75} aria-hidden />
                Private
              </span>
            )}
            <a
              href={`https://github.com/${shownName}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-control underline-offset-2 hover:text-text hover:underline"
            >
              View on GitHub
              <ExternalLink width={12} height={12} strokeWidth={1.75} aria-hidden />
            </a>
          </div>
        </div>
        {!error && (
          <div className="border-t border-border pt-4">
            {build ? (
              <BuildPreview values={previewOf(build)} />
            ) : buildError ? (
              <p className="text-body text-text-muted">Couldn&apos;t read the build settings. You can set them in the next step.</p>
            ) : (
              <BuildPreviewSkeleton />
            )}
          </div>
        )}
      </Card>

      {missing ? (
        <Callout
          tone="warning"
          title="Dreamer can't find this repository"
          onRetry={() => setAttempt((n) => n + 1)}
          action={
            <ButtonLink size="sm" href={GIT_SETTINGS_HREF}>
              {user?.hasGitToken ? "Check the git token" : "Add a git token"}
            </ButtonLink>
          }
        >
          {user?.hasGitToken
            ? "It doesn't exist, or it's private and the saved GitHub token can't read it."
            : "It doesn't exist, or it's private. Private repositories need a GitHub token."}
        </Callout>
      ) : error ? (
        <ErrorCallout title="Couldn't look up the repository" error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <Callout tone="info" title="Only deploy code you trust">
          Its install and build commands run on this server, and the site goes live here.
          {repo && !repo.isPrivate && (
            <>
              {" "}
              It deploys straight from {repo.fullName}. If that isn&apos;t yours and you want to change the code,{" "}
              <a
                href={`https://github.com/${repo.fullName}/fork`}
                target="_blank"
                rel="noreferrer"
                className="rounded-control text-text underline underline-offset-2"
              >
                fork it
              </a>{" "}
              and import your fork.
            </>
          )}
        </Callout>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <ButtonLink href="/dashboard">Cancel</ButtonLink>
        {!error && (
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={FolderTree} disabled={!repo} onClick={() => setPicking(true)}>
              Choose folder or branch
            </Button>
            <Button
              variant="primary"
              iconRight={ArrowRight}
              disabled={!repo}
              onClick={() => repo && setChosen({ rootDirectory: "", branch: repo.defaultBranch })}
            >
              Continue
            </Button>
          </div>
        )}
      </div>

      {repo && picking && (
        <RootDirectoryPicker
          repoFullName={repo.fullName}
          branch={repo.defaultBranch}
          onCancel={() => setPicking(false)}
          onContinue={(rootDirectory, branch) => {
            setPicking(false);
            setChosen({ rootDirectory, branch });
          }}
        />
      )}
    </div>
  );
}
