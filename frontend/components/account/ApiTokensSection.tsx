"use client";

import { KeyRound, SquareTerminal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { focusRing } from "@/components/ui/styles";
import { listApiTokens, revokeApiToken, SCOPES, type ApiToken } from "@/lib/api-tokens";
import { cn } from "@/lib/utils";
import { CreateTokenDialog } from "./CreateTokenDialog";

const ANCHOR = "tokens";
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function ApiTokensSection() {
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    listApiTokens()
      .then((data) => {
        if (cancelled) return;
        setTokens(data);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The page mounts after the sign-in check, too late for the browser's own jump to #tokens.
  useEffect(() => {
    if (window.location.hash === `#${ANCHOR}`) anchorRef.current?.scrollIntoView();
  }, []);

  async function handleRevoke(token: ApiToken) {
    await revokeApiToken(token);
    setTokens((prev) => prev?.filter((t) => t.id !== token.id) ?? null);
  }

  let content: ReactNode;
  if (tokens?.length) {
    content = (
      <Card>
        <ul className="divide-y divide-border" aria-label="API tokens">
          {tokens.map((token) => (
            <TokenRow key={token.id} token={token} onRevoke={() => handleRevoke(token)} />
          ))}
        </ul>
      </Card>
    );
  } else if (tokens) {
    content = (
      <Card>
        <EmptyState
          size="inline"
          icon={KeyRound}
          title="No tokens yet"
          description="Create one for CI, or run dreamer login to sign in from your terminal."
        />
      </Card>
    );
  } else if (error) {
    content = (
      <ErrorCallout
        title="Couldn't load tokens"
        error={error}
        retrying={loading}
        onRetry={() => {
          setLoading(true);
          setAttempt((n) => n + 1);
        }}
      />
    );
  } else {
    content = (
      <SkeletonGroup label="Loading tokens">
        <Card className="divide-y divide-border">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="size-4" />
              <div className="flex flex-1 flex-col gap-1">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-56 max-w-full" />
              </div>
            </div>
          ))}
        </Card>
      </SkeletonGroup>
    );
  }

  return (
    <div id={ANCHOR} ref={anchorRef} className="scroll-mt-8">
      <SettingsSection
        title="API tokens"
        description={
          <>
            Let the CLI, CI and scripts act as you. Changing your password doesn&apos;t revoke them.{" "}
            <Link href="/docs/api-tokens" className={cn("rounded-chip text-accent hover:underline", focusRing)}>
              How tokens work
            </Link>
          </>
        }
        footer={<CreateTokenDialog onCreated={(token) => setTokens((prev) => [token, ...(prev ?? [])])} />}
      >
        {content}
      </SettingsSection>
    </div>
  );
}

function TokenRow({ token, onRevoke }: { token: ApiToken; onRevoke: () => Promise<void> }) {
  const Icon = token.source === "cli" ? SquareTerminal : KeyRound;
  const expired = token.expiresAt !== null && new Date(token.expiresAt) <= new Date();
  const permissions = SCOPES.filter((scope) => token.scopes.includes(scope.id)).map((scope) => scope.label);

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-text-subtle" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-body-strong text-text" title={token.name}>
            {token.name}
          </span>
          {token.source === "cli" && <Badge>CLI</Badge>}
          {expired && <Badge tone="warning">Expired</Badge>}
        </div>
        <span className="text-caption text-text-muted">{permissions.join(", ")}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-caption text-text-subtle">
          <span className="font-mono">{token.hint}…</span>
          <span aria-hidden>·</span>
          {token.lastUsedAt ? <RelativeTime date={token.lastUsedAt} prefix="Last used" /> : <span>Never used</span>}
          <span aria-hidden>·</span>
          <span>{token.expiresAt ? `${expired ? "Expired" : "Expires"} ${DATE.format(new Date(token.expiresAt))}` : "No expiry"}</span>
        </div>
      </div>
      <AlertDialog
        trigger={
          <Button size="sm" className="shrink-0" aria-label={`Revoke ${token.name}`}>
            Revoke
          </Button>
        }
        title={`Revoke ${token.name}?`}
        description="Anything using it stops working right away. This can't be undone."
        confirmLabel="Revoke token"
        onConfirm={onRevoke}
      />
    </li>
  );
}
