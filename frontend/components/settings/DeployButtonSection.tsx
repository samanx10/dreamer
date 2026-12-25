"use client";

import { CopyButton } from "@/components/ui/CopyButton";
import { ButtonLink } from "@/components/ui/Button";
import { DEPLOY_BUTTON_SRC, clonePath, deployButtonMarkdown } from "@/lib/deploy-link";
import { useProject } from "@/lib/project-context";
import { SITE_URL } from "@/lib/site";
import { SettingsSection } from "./SettingsSection";

/** The README button, pointing at this server. Only for public repositories. */
export function DeployButtonSection() {
  const { project } = useProject();
  if (!project.repoFullName || project.isPrivate) return null;
  const markdown = deployButtonMarkdown(project.repoFullName);

  return (
    <SettingsSection
      title="Deploy button"
      description={
        <>
          Put this in a README to deploy the repository here in a few clicks. It opens{" "}
          <span className="font-mono text-caption text-text wrap-anywhere">{SITE_URL}</span>, so it only works for people who can reach
          this server and sign in to it.
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, shown exactly as a README shows it */}
        <img src={DEPLOY_BUTTON_SRC} alt="Deploy with Dreamer" width={172} height={32} />
        <ButtonLink href={clonePath(project.repoFullName)} variant="ghost" size="sm">
          Try the link
        </ButtonLink>
      </div>
      <div className="flex items-start gap-2 rounded-card border border-border bg-surface p-3">
        <code className="min-w-0 flex-1 font-mono text-caption break-all text-text-muted">{markdown}</code>
        <CopyButton value={markdown} label="Copy Markdown" />
      </div>
    </SettingsSection>
  );
}
