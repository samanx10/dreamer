import type { ReactNode } from "react";
import { Folder, GitBranch, GitFork, Layers, Lock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Stepper } from "@/components/ui/Stepper";
import { cn } from "@/lib/utils";

export const NEW_PROJECT_STEPS = ["Import", "Configure", "Deploy"];

/**
 * Layout every new-project step shares: the stepper, a page header, the
 * form column, an optional sticky summary on the right (stacks under the
 * form on small screens) and a footer row with Back on the left and the
 * primary action on the right.
 */
export function NewProjectShell({
  step,
  title,
  description,
  aside,
  footer,
  children,
}: {
  step: number;
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Stepper steps={NEW_PROJECT_STEPS} current={step} label="New project steps" />
      <PageHeader title={title} description={description} />
      <div className={cn("grid gap-6", aside ? "lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start" : "max-w-3xl")}>
        <div className="flex min-w-0 flex-col gap-6">
          {children}
          {footer && <div className="flex items-center justify-between gap-2 border-t border-border pt-4">{footer}</div>}
        </div>
        {aside && <aside className="lg:sticky lg:top-6">{aside}</aside>}
      </div>
    </div>
  );
}

export interface ProjectSummary {
  repoFullName: string;
  isPrivate: boolean;
  branch: string;
  rootDirectory: string;
  framework?: string;
  projectName?: string;
  buildCommand?: string;
  outputDirectory?: string;
}

function SummaryRow({ label, icon: Icon, children, mono }: { label: string; icon?: typeof Folder; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-text-subtle">{label}</dt>
      <dd className={cn("flex min-w-0 items-center gap-1.5 text-body text-text", mono && "font-mono")}>
        {Icon && <Icon width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />}
        <span className="truncate">{children}</span>
      </dd>
    </div>
  );
}

/** What will be created and deployed, kept in view on the configure and deploy steps. */
export function ProjectSummaryCard({ summary }: { summary: ProjectSummary }) {
  return (
    <Card className="flex flex-col gap-4 p-4">
      <h2 className="text-body-strong text-text">Summary</h2>
      <dl className="flex flex-col gap-3">
        {summary.projectName && <SummaryRow label="Project">{summary.projectName}</SummaryRow>}
        <SummaryRow label="Repository" icon={GitFork}>
          {summary.repoFullName}
          {summary.isPrivate && <Lock width={12} height={12} strokeWidth={1.75} aria-label="Private" className="ml-1 inline text-text-subtle" />}
        </SummaryRow>
        <SummaryRow label="Branch" icon={GitBranch} mono>
          {summary.branch}
        </SummaryRow>
        <SummaryRow label="Root directory" icon={Folder} mono>
          {summary.rootDirectory ? summary.rootDirectory : "./"}
        </SummaryRow>
        {summary.framework && (
          <SummaryRow label="Framework" icon={Layers}>
            {summary.framework}
          </SummaryRow>
        )}
        {summary.buildCommand !== undefined && (
          <SummaryRow label="Build command" mono>
            {summary.buildCommand || "None"}
          </SummaryRow>
        )}
        {summary.outputDirectory !== undefined && (
          <SummaryRow label="Output directory" mono>
            {summary.outputDirectory || "."}
          </SummaryRow>
        )}
      </dl>
    </Card>
  );
}
