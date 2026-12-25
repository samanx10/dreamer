"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GitFork, KeyRound, Search, SearchX } from "lucide-react";
import { useAuth } from "@/app/providers";
import { listGithubRepos, describeApiError, getErrorRequestId } from "@/lib/dashboard-api";
import type { GithubRepoSummary } from "@/lib/dashboard-types";
import { GIT_SETTINGS_HREF } from "@/lib/git-settings";
import { buttonClasses } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { NewProjectShell } from "./NewProjectShell";
import { PublicRepoSearch } from "./PublicRepoSearch";
import { TemplateGallery } from "./TemplateGallery";
import { REPO_LIST, RepoRow, RepoRowsSkeleton, repoCountLabel } from "./RepoRow";

const TITLE = "Import a Git repository";

/**
 * No personal access token stored yet: the repo list would be empty, so
 * point at Account > Git instead. Public repositories still work through
 * the search below, with no token at all.
 */
function NoGitToken({ onSelect }: { onSelect: (repo: GithubRepoSummary) => void }) {
  return (
    <NewProjectShell step={0} title={TITLE}>
      <EmptyState
        icon={KeyRound}
        title="Add a git token"
        description="Save a GitHub personal access token to list your repositories, private ones included. Public repositories work without one."
        action={
          <Link href={GIT_SETTINGS_HREF} className={buttonClasses({ variant: "primary" })}>
            <KeyRound width={14} height={14} strokeWidth={1.75} aria-hidden />
            Add a git token
          </Link>
        }
      />
      <TemplateGallery />
      <PublicRepoSearch onSelect={onSelect} />
    </NewProjectShell>
  );
}

export function RepoPicker({ onSelect }: { onSelect: (repo: GithubRepoSummary) => void }) {
  const { user } = useAuth();
  const hasToken = user?.hasGitToken ?? false;
  const [repos, setRepos] = useState<GithubRepoSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorRequestId, setErrorRequestId] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!hasToken) return;
    let cancelled = false;
    listGithubRepos()
      .then((list) => {
        if (!cancelled) setRepos(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(describeApiError(err, "Failed to load repositories"));
        setErrorRequestId(getErrorRequestId(err));
      });
    return () => {
      cancelled = true;
    };
  }, [hasToken]);

  if (!hasToken) return <NoGitToken onSelect={onSelect} />;

  const filtered = repos?.filter((r) => r.name.toLowerCase().includes(query.toLowerCase())) ?? null;

  return (
    <NewProjectShell step={0} title={TITLE} description="Pick a repository to deploy. Next you choose its folder and branch.">
      {error ? (
        <>
          <Callout tone="danger" title="Couldn't load your repositories" requestId={errorRequestId}>
            {error} If the token was revoked or expired, replace it in{" "}
            <Link href={GIT_SETTINGS_HREF} className="text-text underline underline-offset-2">
              Account &gt; Git
            </Link>
            .
          </Callout>
          <PublicRepoSearch onSelect={onSelect} />
        </>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search
                width={14}
                height={14}
                strokeWidth={1.75}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-subtle"
              />
              <Input
                type="search"
                name="repo-filter"
                aria-label="Search repositories"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search repositories"
                className="pl-8"
              />
            </div>

            <p className="sr-only" aria-live="polite">
              {filtered ? `${repoCountLabel(filtered.length)}${query ? ` match "${query}"` : ""}` : ""}
            </p>

            {!repos ? (
              <Card>
                <RepoRowsSkeleton />
              </Card>
            ) : repos.length === 0 ? (
              <EmptyState
                size="inline"
                icon={GitFork}
                title="No repositories yet"
                description="This token can't see any repositories. Check its repository access on GitHub, or use a different token."
                className="rounded-card border border-dashed border-border"
              />
            ) : filtered?.length === 0 ? (
              <EmptyState
                size="inline"
                icon={SearchX}
                title="No matches"
                description={`No repositories match "${query}".`}
                className="rounded-card border border-dashed border-border"
              />
            ) : (
              <Card>
                <ul className={REPO_LIST}>
                  {filtered?.map((repo) => <RepoRow key={repo.repositoryId} repo={repo} onSelect={onSelect} />)}
                </ul>
              </Card>
            )}

            <Link
              href={GIT_SETTINGS_HREF}
              className="self-start rounded-control text-caption text-text-muted underline-offset-2 hover:text-text hover:underline"
            >
              Don&apos;t see a repository? Check the git token
            </Link>
          </div>
          <TemplateGallery />
          <PublicRepoSearch onSelect={onSelect} />
        </>
      )}
    </NewProjectShell>
  );
}
