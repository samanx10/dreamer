"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createDeployment, createEnvVariable, createProject } from "@/lib/dashboard-api";
import { toast } from "@/components/ui/Toaster";
import { pluralize } from "@/lib/format";
import { reportError } from "@/lib/mutation";
import type { GithubRepoSummary } from "@/lib/dashboard-types";
import { RepoPicker } from "@/components/new-project/RepoPicker";
import { RootDirectoryPicker } from "@/components/new-project/RootDirectoryPicker";
import { BuildConfigForm, type BuildConfigValues } from "@/components/new-project/BuildConfigForm";
import { NewProjectEnvVarsForm, type StagedEnvVar } from "@/components/new-project/NewProjectEnvVarsForm";
import type { ProjectSummary } from "@/components/new-project/NewProjectShell";

type WizardStep =
  | { name: "pick-repo" }
  | { name: "pick-root-directory"; repo: GithubRepoSummary }
  // `branch` carries whatever the user picked in the Root Directory
  // step's branch dropdown, which may differ from repo.defaultBranch.
  | { name: "configure-build"; repo: GithubRepoSummary; rootDirectory: string; branch: string }
  | {
      name: "env-vars-and-deploy";
      repo: GithubRepoSummary;
      rootDirectory: string;
      buildConfig: BuildConfigValues;
      branch: string;
      /** Display label of the chosen preset, for the summary card. */
      frameworkLabel: string;
    };

/**
 * Builds the same https://github.com/owner/repo URL shape createProject's
 * repoUrl field expects, for display/fallback purposes: the authoritative
 * link to a repo is repositoryId (sent alongside this), not repoUrl parsing.
 */
function repoUrlFromFullName(fullName: string): string {
  return `https://github.com/${fullName}`;
}

/** Where the wizard starts when the repository was chosen elsewhere (a clone link). */
export interface WizardStart {
  repo: GithubRepoSummary;
  rootDirectory: string;
  branch: string;
}

export function NewProjectWizard({
  initial,
  onExit,
}: {
  /** Skips the repository and folder steps. */
  initial?: WizardStart;
  /** Back from the first step shown, when `initial` is given. */
  onExit?: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<WizardStep>(initial ? { name: "configure-build", ...initial } : { name: "pick-repo" });
  const [deploying, setDeploying] = useState(false);

  async function handleDeploy(envVars: StagedEnvVar[]) {
    if (step.name !== "env-vars-and-deploy") return;
    const { repo, rootDirectory, buildConfig, branch } = step;

    setDeploying(true);

    // Batch flow: every call is silent and the wizard reports once, with the
    // step that failed (05-screen-specs "Toast policy").
    let failureTitle = "Couldn't create project";
    let createdProjectId: string | null = null;
    try {
      // 1. Create the project with the resolved build config — see
      // createProjectSchema on the API for why every one of these fields
      // is accepted at creation time now, not just from Settings afterward.
      // defaultBranch is the branch the user picked in the Root Directory
      // step — not necessarily repo.defaultBranch — since that's the branch
      // this project should actually build and deploy from.
      const project = await createProject({
        name: buildConfig.projectName,
        repoUrl: repoUrlFromFullName(repo.fullName),
        repositoryId: repo.repositoryId,
        defaultBranch: branch,
        isPrivate: repo.isPrivate,
        rootDirectory: rootDirectory || undefined,
        buildCommand: buildConfig.buildCommand || undefined,
        installCommand: buildConfig.installCommand || undefined,
        outputDirectory: buildConfig.outputDirectory || undefined,
        frameworkPresetId: buildConfig.frameworkPresetId,
      }, { silent: true });
      createdProjectId = project.id;

      // 2. Create each staged env var against the now-real project id.
      // Sequential, not Promise.all — env-variables.service.ts enforces a
      // unique (projectId, key) constraint, and sequential creation gives
      // a clean "variable 3 of 5 failed" error if one key is invalid,
      // rather than a tangle of concurrent rejections to sort through.
      for (const [index, envVar] of envVars.entries()) {
        failureTitle = `Created ${project.name}, but variable ${index + 1} of ${envVars.length} (${envVar.key}) failed`;
        await createEnvVariable(
          project.id,
          {
            key: envVar.key,
            value: envVar.value,
            environments: envVar.environments,
          },
          { silent: true },
        );
      }

      // 3. Kick off the first deployment immediately and land on its
      // detail page so the build logs stream in just like the previous
      // wizard flow did before the regression. This redirect is the only
      // code path that can produce a project's first-ever deployment, so
      // firstDeploy=1 is safe to set unconditionally here.
      failureTitle = `Created ${project.name}, but the first deployment didn't start`;
      const deployment = await createDeployment(project.id, undefined, { silent: true });
      toast.success(`Created ${project.name}`, {
        description:
          envVars.length > 0
            ? `${pluralize(envVars.length, "variable")} saved. First deployment started.`
            : "First deployment started.",
      });
      router.push(`/project/${project.id}/deployments/${deployment.id}?firstDeploy=1`);
    } catch (err) {
      reportError(failureTitle, err);
      setDeploying(false);
      // The project exists even though a later step failed: open it rather
      // than leave the user on a wizard that would create a duplicate.
      if (createdProjectId) router.push(`/project/${createdProjectId}/env`);
    }
  }

  function summaryOf(repo: GithubRepoSummary, branch: string, rootDirectory: string): ProjectSummary {
    return { repoFullName: repo.fullName, isPrivate: repo.isPrivate, branch, rootDirectory };
  }

  switch (step.name) {
    case "pick-repo":
    case "pick-root-directory":
      // The root directory dialog opens over the repo list, so cancelling
      // it lands back where the user was.
      return (
        <>
          <RepoPicker onSelect={(repo) => setStep({ name: "pick-root-directory", repo })} />
          {step.name === "pick-root-directory" && (
            <RootDirectoryPicker
              repoFullName={step.repo.fullName}
              branch={step.repo.defaultBranch}
              onCancel={() => setStep({ name: "pick-repo" })}
              onContinue={(rootDirectory, branch) =>
                setStep({ name: "configure-build", repo: step.repo, rootDirectory, branch })
              }
            />
          )}
        </>
      );

    case "configure-build":
      return (
        <BuildConfigForm
          repoFullName={step.repo.fullName}
          repoName={step.repo.name}
          branch={step.branch}
          rootDirectory={step.rootDirectory}
          summary={summaryOf(step.repo, step.branch, step.rootDirectory)}
          onBack={onExit ?? (() => setStep({ name: "pick-root-directory", repo: step.repo }))}
          onContinue={(buildConfig, frameworkLabel) =>
            setStep({
              name: "env-vars-and-deploy",
              repo: step.repo,
              rootDirectory: step.rootDirectory,
              buildConfig,
              branch: step.branch,
              frameworkLabel,
            })
          }
        />
      );

    case "env-vars-and-deploy":
      return (
        <NewProjectEnvVarsForm
          deploying={deploying}
          summary={{
            ...summaryOf(step.repo, step.branch, step.rootDirectory),
            projectName: step.buildConfig.projectName,
            framework: step.frameworkLabel,
            buildCommand: step.buildConfig.buildCommand,
            outputDirectory: step.buildConfig.outputDirectory,
          }}
          onBack={() =>
            setStep({
              name: "configure-build",
              repo: step.repo,
              rootDirectory: step.rootDirectory,
              branch: step.branch,
            })
          }
          onDeploy={handleDeploy}
        />
      );
  }
}
