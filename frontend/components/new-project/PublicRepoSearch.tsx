"use client";

import { useState } from "react";
import { Search, SearchX } from "lucide-react";
import { searchPublicRepos, describeApiError, getErrorRequestId } from "@/lib/dashboard-api";
import type { GithubRepoSummary } from "@/lib/dashboard-types";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { REPO_LIST, RepoRow, repoCountLabel } from "./RepoRow";

/**
 * Search ANY public GitHub repo by name, separate from the token-backed repo
 * list above it (RepoPicker.tsx), not a filter on it: it works with no token
 * at all, and covers repos the token's account doesn't own, which would
 * never show up in that list.
 *
 * A plain text query, not a URL paste: matches how the token-backed list
 * works (pick from names, not links), and the same repositoryId lands on
 * the project either way.
 */
export function PublicRepoSearch({ onSelect }: { onSelect: (repo: GithubRepoSummary) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GithubRepoSummary[] | null>(null);
  // The query the shown results belong to, so editing the field doesn't
  // rewrite the "no matches" message.
  const [searchedQuery, setSearchedQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorRequestId, setErrorRequestId] = useState<string | undefined>(undefined);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;

    setSearching(true);
    setError(null);
    try {
      setResults(await searchPublicRepos(query.trim()));
      setSearchedQuery(query.trim());
    } catch (err) {
      setError(describeApiError(err, "Failed to search GitHub repositories"));
      setErrorRequestId(getErrorRequestId(err));
      setResults(null);
    } finally {
      setSearching(false);
    }
  }

  return (
    <section aria-labelledby="public-repo-search-title" className="flex flex-col gap-3 border-t border-border pt-6">
      <div className="flex flex-col gap-1">
        <h2 id="public-repo-search-title" className="text-body-strong text-text">
          Import a public repository
        </h2>
        <p className="text-body text-text-muted">
          Not yours, or no git token set? Search any public GitHub repository by name and deploy it right away.
          Public repositories need no token to clone.
        </p>
      </div>

      <form onSubmit={handleSearch} role="search" className="flex gap-2">
        <div className="relative flex-1">
          <Search
            width={14}
            height={14}
            strokeWidth={1.75}
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-subtle"
          />
          <Input
            type="search"
            name="public-repo-search"
            aria-label="Search public repositories"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="owner/repo or a name"
            className="pl-8"
          />
        </div>
        <Button type="submit" variant="secondary" loading={searching} disabled={!query.trim()}>
          Search
        </Button>
      </form>

      <p className="sr-only" aria-live="polite">
        {results ? `${repoCountLabel(results.length)} found` : ""}
      </p>

      {error && (
        <Callout tone="danger" title="Search failed" requestId={errorRequestId}>
          {error}
        </Callout>
      )}

      {results &&
        (results.length === 0 ? (
          <EmptyState
            size="inline"
            icon={SearchX}
            title="No public repositories found"
            description={`Nothing matches "${searchedQuery}". Check the spelling, or search by owner/repo.`}
          />
        ) : (
          <Card>
            <ul className={REPO_LIST}>
              {results.map((repo) => (
                <RepoRow key={repo.repositoryId} repo={repo} onSelect={onSelect} />
              ))}
            </ul>
          </Card>
        ))}
    </section>
  );
}
