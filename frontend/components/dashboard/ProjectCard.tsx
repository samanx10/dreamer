"use client";

import { Check, Copy, ExternalLink, GitBranch, GitCommitHorizontal, MoreHorizontal, Rocket, Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { ButtonGroup } from "@/components/ui/ButtonGroup";
import { CardLink } from "@/components/ui/Card";
import { useCopy } from "@/components/ui/CopyButton";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, MenuItem, MenuLinkItem, MenuSeparator } from "@/components/ui/Menu";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLight, StatusPill } from "@/components/ui/StatusPill";
import { Tooltip } from "@/components/ui/Tooltip";
import { focusRing } from "@/components/ui/styles";
import { createDeployment } from "@/lib/dashboard-api";
import type { ProjectWithLatestDeployment } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { getProductionUrl } from "@/lib/projects-context";
import { cn } from "@/lib/utils";
import { firstLine, stripProtocol } from "./deployment-display";
import { RequestsSparkline } from "./RequestsSparkline";

/**
 * One project as a single link card. The visit link and the actions menu are
 * siblings laid over the card's top-right corner, never nested inside the link.
 */
export function ProjectCard({ project }: { project: ProjectWithLatestDeployment }) {
  const latest = project.latestDeployment;
  const liveUrl = getProductionUrl(project);
  const isCurrent = !project.activeDeploymentId || latest?.id === project.activeDeploymentId;
  const commit = firstLine(latest?.commitMessage);
  const branch = latest?.branch ?? project.defaultBranch;

  return (
    <div className="relative h-full min-w-0 animate-in">
      <CardLink href={`/project/${project.id}`} className="flex h-full flex-col p-4">
        <div className="flex min-w-0 items-center gap-3 pr-20">
          <Avatar name={project.name} shape="square" />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-body-strong text-text">{project.name}</span>
            <span className="truncate font-mono text-caption text-text-subtle">{project.slug}</span>
          </div>
        </div>

        <div className="mt-4 flex min-w-0 items-center gap-2">
          {latest ? (
            <StatusPill status={latest.status} isCurrent={isCurrent} queuedSince={latest.createdAt} />
          ) : (
            <span className="text-caption text-text-subtle">No deployments yet</span>
          )}
          {liveUrl && <LiveUrl url={liveUrl} older={Boolean(latest) && !isCurrent} />}
        </div>

        <p className="mt-2 flex min-w-0 items-center gap-1.5 text-caption text-text-subtle">
          <GitCommitHorizontal width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
          <span className="truncate">{commit ?? (latest ? "No commit message" : "Deploy to see your first build here")}</span>
          {latest?.commitAuthor && <span className="max-w-24 shrink-0 truncate">by {latest.commitAuthor}</span>}
        </p>
        {liveUrl && <RequestsSparkline hours={project.requests24h} className="mt-3" />}

        <div aria-hidden className="min-h-4 flex-1" />
        <div className="flex min-w-0 items-center gap-3 border-t border-border pt-3 text-caption text-text-subtle">
          <span className="flex min-w-0 items-center gap-1">
            <GitBranch width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
            <span className="truncate font-mono">{branch}</span>
          </span>
          <span className="shrink-0 tabular">{pluralize(project.deploymentCount, "deployment")}</span>
          {latest && <RelativeTime date={latest.createdAt} className="ml-auto shrink-0" />}
        </div>
      </CardLink>

      <ButtonGroup label={`${project.name} actions`} className="absolute top-3 right-3">
        {liveUrl && (
          <Tooltip content="Open live site">
            <a
              href={liveUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${project.name} live site (opens in a new tab)`}
              className={cn(
                "inline-flex size-7 items-center justify-center rounded-control text-text-subtle transition-colors duration-instant hover:bg-surface-hover hover:text-text",
                focusRing,
              )}
            >
              <ExternalLink width={16} height={16} strokeWidth={1.75} aria-hidden />
            </a>
          </Tooltip>
        )}
        <ProjectCardMenu project={project} liveUrl={liveUrl} />
      </ButtonGroup>
    </div>
  );
}

/** The URL serving traffic. `older`: the newest build isn't the one serving, so a green light says the site is still up. */
export function LiveUrl({ url, older }: { url: string; older: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 font-mono text-caption text-text-muted">
      {older && (
        <>
          <StatusLight tone="success" kind="steady" />
          <span className="sr-only">Still live at </span>
        </>
      )}
      <span className="truncate">{stripProtocol(url)}</span>
    </span>
  );
}

export function ProjectCardMenu({ project, liveUrl }: { project: ProjectWithLatestDeployment; liveUrl: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const { copied, copy } = useCopy();

  async function handleDeploy() {
    setDeploying(true);
    try {
      const deployment = await createDeployment(project.id);
      router.push(`/project/${project.id}/deployments/${deployment.id}`);
    } catch {
      // Reported by the mutation toast.
      setDeploying(false);
    }
  }

  async function handleCopy() {
    if (!liveUrl) return;
    if (await copy(liveUrl)) setTimeout(() => setOpen(false), 700);
  }

  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${project.name}`} size="sm" loading={deploying} />}
    >
      <MenuItem icon={Rocket} onClick={() => void handleDeploy()} disabled={deploying}>
        Deploy
      </MenuItem>
      {liveUrl ? (
        <MenuLinkItem icon={ExternalLink} href={liveUrl} external>
          Open live site
        </MenuLinkItem>
      ) : (
        <MenuItem icon={ExternalLink} disabled hint="Nothing is live">
          Open live site
        </MenuItem>
      )}
      <MenuItem
        icon={copied ? Check : Copy}
        onClick={() => void handleCopy()}
        disabled={!liveUrl}
        hint={liveUrl ? undefined : "Nothing is live"}
        closeOnClick={false}
      >
        {copied ? "Copied" : "Copy URL"}
      </MenuItem>
      <MenuSeparator />
      <MenuLinkItem icon={Settings} href={`/project/${project.id}/settings`}>
        Settings
      </MenuLinkItem>
    </Menu>
  );
}

/** Same footprint as ProjectCard, so nothing shifts when the list arrives. */
export function ProjectCardSkeleton() {
  return (
    <div className="flex flex-col rounded-card border border-border bg-surface p-4 shadow-card">
      <div className="flex items-center gap-3">
        <Skeleton className="size-7" />
        <div className="flex flex-col gap-1">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Skeleton className="h-5 w-14 rounded-chip" />
        <Skeleton className="h-3 w-36" />
      </div>
      <Skeleton className="mt-3 h-3 w-48" />
      <div className="mt-4 flex items-center gap-3 border-t border-border pt-3">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-20" />
        <Skeleton className="ml-auto h-3 w-12" />
      </div>
    </div>
  );
}
