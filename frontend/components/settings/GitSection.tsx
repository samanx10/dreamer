"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Callout } from "@/components/ui/Callout";
import { Field, TextField } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import Link from "next/link";
import { listRepoBranches, updateProject } from "@/lib/dashboard-api";
import type { RepoBranch } from "@/lib/dashboard-types";
import { useProject } from "@/lib/project-context";
import { RedeployCallout } from "./RedeployCallout";
import { SectionSaveBar, SettingsSection } from "./SettingsSection";

/** Where the server-side switch (ENABLE_PUSH_DEPLOY + the webhook secret) is explained. */
const PUSH_TO_DEPLOY_DOCS = "/docs/self-hosting#optional-push-to-deploy-on-git-push";

export function GitSection() {
  const { project, refreshProject } = useProject();
  const [branch, setBranch] = useState(project.defaultBranch);
  const [autoDeploy, setAutoDeploy] = useState(project.autoDeployEnabled);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [redeployBranch, setRedeployBranch] = useState<string | null>(null);

  // Branches come straight from GitHub so the production branch is picked,
  // not typed. If they can't be fetched, the field falls back to text input.
  const [branches, setBranches] = useState<RepoBranch[] | null>(null);
  const [branchesFailed, setBranchesFailed] = useState(false);
  const requested = useRef(false);
  const canListBranches = Boolean(project.repoFullName);

  useEffect(() => {
    if (requested.current || !project.repoFullName) return;
    requested.current = true;
    listRepoBranches(project.repoFullName, project.defaultBranch)
      .then(setBranches)
      .catch(() => setBranchesFailed(true));
  }, [project.repoFullName, project.defaultBranch]);

  const branchesLoading = canListBranches && branches === null && !branchesFailed;
  // The saved branch stays selectable even if GitHub no longer lists it.
  const options = (
    branches && !branches.some((b) => b.name === branch) ? [{ name: branch, isDefault: false }, ...branches] : (branches ?? [])
  ).map((b) => ({ value: b.name, label: b.name, hint: b.isDefault ? "Repo default" : undefined }));

  const dirty = branch.trim() !== project.defaultBranch || autoDeploy !== project.autoDeployEnabled;
  const branchError = branch.trim() ? undefined : "Enter a branch name.";

  function discard() {
    setBranch(project.defaultBranch);
    setAutoDeploy(project.autoDeployEnabled);
    setAttempted(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (!dirty || branchError) return;
    const branchChanged = branch.trim() !== project.defaultBranch;
    setSaving(true);
    try {
      const updated = await updateProject(project.id, {
        defaultBranch: branch.trim(),
        autoDeployEnabled: autoDeploy,
      });
      setBranch(updated.defaultBranch);
      setAutoDeploy(updated.autoDeployEnabled);
      setAttempted(false);
      if (branchChanged) setRedeployBranch(updated.defaultBranch);
      await refreshProject().catch(() => undefined);
    } catch {
      // Reported by the mutation toast.
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="git"
      title="Git"
      description={
        <>
          Deployments of the production branch are tagged Production; every other branch is tagged Preview.
          {project.repoFullName && (
            <>
              {" "}
              Repository: <span className="font-mono text-text">{project.repoFullName}</span>.
            </>
          )}
        </>
      }
      onSubmit={handleSubmit}
      footer={<SectionSaveBar dirty={dirty} saving={saving} onDiscard={discard} />}
    >
      {branches ? (
        <Field label="Production branch">
          {(control) => (
            <Select
              id={control.id}
              aria-describedby={control["aria-describedby"]}
              value={branch}
              onValueChange={setBranch}
              options={options}
            />
          )}
        </Field>
      ) : (
        <TextField
          label="Production branch"
          mono
          autoComplete="off"
          spellCheck={false}
          value={branch}
          onChange={(event) => setBranch(event.target.value)}
          disabled={branchesLoading}
          hint={branchesLoading ? "Loading branches…" : undefined}
          helper={branchesFailed ? "Couldn't load branches from GitHub. Type the branch name instead." : undefined}
          error={attempted ? branchError : undefined}
        />
      )}

      <Switch
        label={
          <span className="inline-flex items-center gap-2">
            Deploy on push
            {project.autoDeployReady ? <Badge tone="success">Connected</Badge> : <Badge tone="warning">Not connected</Badge>}
          </span>
        }
        description={
          <>
            A push to <span className="font-mono">{branch || "the production branch"}</span> deploys that exact commit,
            once push-to-deploy is turned on for this server (see{" "}
            <Link href={PUSH_TO_DEPLOY_DOCS} className="underline underline-offset-2 hover:text-text">
              push-to-deploy
            </Link>
            ).
          </>
        }
        checked={autoDeploy}
        onCheckedChange={setAutoDeploy}
      />

      {!project.autoDeployReady && (
        <Callout tone="warning" title="This project isn't linked to a GitHub repository ID">
          A push can&apos;t trigger a deploy for it. That normally only happens for a project created outside the
          import wizard. You can still deploy by hand.
        </Callout>
      )}

      {redeployBranch && !dirty && (
        <RedeployCallout projectId={project.id} title={`Production now follows ${redeployBranch}`} onDismiss={() => setRedeployBranch(null)}>
          The live deployment was built from the previous branch. Redeploy to ship {redeployBranch}.
        </RedeployCallout>
      )}
    </SettingsSection>
  );
}
