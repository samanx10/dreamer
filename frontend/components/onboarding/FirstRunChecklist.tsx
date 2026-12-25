"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { Mascot } from "@/components/mascot/Mascot";
import { templatePath, useTemplates } from "@/components/new-project/TemplateGallery";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { getOnboardingStatus } from "@/lib/dashboard-api";
import { TERMINAL_STATUSES, type OnboardingStatus } from "@/lib/dashboard-types";
import { onDeploymentEvent } from "@/lib/deployment-events";
import { nextFirstRunStep, type FirstRunStep } from "@/lib/first-run";
import { onProjectsChanged } from "@/lib/projects-events";
import { GIT_SETTINGS_HREF } from "@/lib/git-settings";
import { cn } from "@/lib/utils";

const POLL_MS = 5000;

const isBuilding = (status: OnboardingStatus | null) =>
  Boolean(status?.deployment && !status.hasBeenLive && !TERMINAL_STATUSES.includes(status.deployment.status));

/**
 * What the user has done so far, from the API. It's read again whenever
 * something may have changed, and every few seconds while the first build runs.
 */
export function useOnboardingStatus(enabled: boolean): { status: OnboardingStatus | null; settled: boolean } {
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [settled, setSettled] = useState(false);

  const refresh = useCallback(() => {
    getOnboardingStatus()
      .then(setStatus)
      // The checklist is a help, not a page: without it the dashboard still works.
      .catch(() => undefined)
      .finally(() => setSettled(true));
  }, []);

  const finished = Boolean(status?.hasBeenLive);
  useEffect(() => {
    if (!enabled || finished) return;
    refresh();
    const stops = [onProjectsChanged(refresh), onDeploymentEvent(refresh)];
    window.addEventListener("focus", refresh);
    return () => {
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", refresh);
    };
  }, [enabled, finished, refresh]);

  const building = isBuilding(status);
  useEffect(() => {
    if (!enabled || !building) return;
    const id = setInterval(() => {
      if (!document.hidden) refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [enabled, building, refresh]);

  return { status, settled };
}

function Step({
  index,
  done,
  active,
  title,
  detail,
  children,
}: {
  index: number;
  done: boolean;
  active: boolean;
  title: string;
  detail: string;
  /** The step's actions, shown while it's the next thing to do. */
  children?: ReactNode;
}) {
  return (
    <li aria-current={active ? "step" : undefined} className="flex gap-3 px-4 py-3">
      <span
        aria-hidden
        className={cn(
          "mt-px flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-caption tabular-nums",
          done ? "border-primary bg-primary text-on-primary" : active ? "border-text text-text" : "border-border-input text-text-subtle",
        )}
      >
        {done ? <Check width={12} height={12} strokeWidth={2.5} /> : index}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className={cn("text-body-strong", done || active ? "text-text" : "text-text-muted")}>
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </p>
        {!done && <p className="text-body text-text-muted">{detail}</p>}
        {active && children && <div className="mt-2 flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </li>
  );
}

function liveDetail(status: OnboardingStatus): string {
  if (!status.project || !status.deployment) return "Dreamer builds it and gives you a URL.";
  if (isBuilding(status)) return `${status.project.name} is building now.`;
  if (status.deployment.status === "FAILED" || status.deployment.status === "ERROR") {
    return `The last build of ${status.project.name} failed. Its log says why.`;
  }
  return `${status.project.name} isn't live yet.`;
}

export function FirstRunChecklist({ status, onDismiss }: { status: OnboardingStatus; onDismiss: () => void }) {
  const templates = useTemplates();
  const next: FirstRunStep = nextFirstRunStep(status);
  const done = [status.gitTokenSet, Boolean(status.project), status.hasBeenLive].filter(Boolean).length;
  const { project, deployment } = status;
  const failed = deployment?.status === "FAILED" || deployment?.status === "ERROR";

  return (
    <Card role="region" aria-labelledby="first-run-title" className="max-w-3xl overflow-hidden">
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Mascot size={36} state={isBuilding(status) ? "egg" : "idle"} frozen paper="var(--surface)" />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id="first-run-title" className="text-title-sm text-text">
            Get your first site live
          </h2>
          <p className="text-caption text-text-subtle tabular">{done} of 3 done</p>
        </div>
        <IconButton icon={X} label="Hide this checklist" onClick={onDismiss} />
      </div>
      <ol className="divide-y divide-border">
        <Step
          index={1}
          done={status.gitTokenSet}
          active={next === "token"}
          title="Add a GitHub token"
          detail={
            project
              ? "Optional for a public repository. Needed for private ones."
              : "Lists your repositories, private ones included. It stays encrypted on this server."
          }
        >
          <ButtonLink href={GIT_SETTINGS_HREF} variant="primary" size="sm">
            Add a token
          </ButtonLink>
          <ButtonLink href="/dashboard/new" variant="ghost" size="sm">
            Use a public repository
          </ButtonLink>
        </Step>
        <Step
          index={2}
          done={Boolean(project)}
          active={next === "project"}
          title={templates.length > 0 ? "Import a repository or pick a template" : "Import a repository"}
          detail="Dreamer works out the framework and the build settings."
        >
          <ButtonLink href="/dashboard/new" variant="primary" size="sm">
            Import a repository
          </ButtonLink>
          {templates.map((template) => (
            <ButtonLink key={template.id} href={templatePath(template.id)} size="sm" aria-label={`Start from the ${template.name} template`}>
              {template.name}
            </ButtonLink>
          ))}
        </Step>
        <Step index={3} done={status.hasBeenLive} active={next === "live"} title="Get the first deploy live" detail={liveDetail(status)}>
          {project && (
            <ButtonLink
              href={deployment ? `/project/${project.id}/deployments/${deployment.id}` : `/project/${project.id}`}
              variant="primary"
              size="sm"
            >
              {isBuilding(status) ? "Watch the build" : failed ? "Open the build log" : "Open the project"}
            </ButtonLink>
          )}
        </Step>
      </ol>
    </Card>
  );
}
