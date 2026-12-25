"use client";

import { ExternalLink, LogOut, Trash2 } from "lucide-react";
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/app/providers";
import { ApiTokensSection } from "@/components/account/ApiTokensSection";
import { SessionRow } from "@/components/dashboard/SessionRow";
import { GithubIcon } from "@/components/icons";
import { MascotSettingsSection } from "@/components/mascot/MascotSettingsSection";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { useSignOut } from "@/components/shell/use-sign-out";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { focusRing } from "@/components/ui/styles";
import * as authApi from "@/lib/auth";
import type { AuthSession } from "@/lib/auth";
import { changePassword, removeGitToken, revokeSession, saveGitToken } from "@/lib/dashboard-api";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

const MIN_PASSWORD_LENGTH = 8;

function AccountPageContent() {
  const { user, refreshUser } = useAuth();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Account"
        description={
          user ? (
            <>
              Signed in as <span className="text-text">{user.email}</span>
            </>
          ) : undefined
        }
      />

      <div className="flex flex-col">
        <GitTokenSection hasToken={user?.hasGitToken ?? false} onChanged={refreshUser} />
        <PasswordSection />
        <ApiTokensSection />
        <MascotSettingsSection />
        <SessionsSection />
      </div>
    </div>
  );
}

/**
 * Git access is one personal access token, not a GitHub App. The token is
 * write-only: the API only reports hasGitToken, so there is nothing to
 * prefill, and saving simply replaces whatever is stored.
 */
function GitTokenSection({ hasToken, onChanged }: { hasToken: boolean; onChanged: () => Promise<void> }) {
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const value = token.trim();
    if (!value) return;
    setSaving(true);
    try {
      await saveGitToken(value);
      setToken("");
      await onChanged();
    } catch {
      // Reported by the mutation toast.
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    await removeGitToken();
    await onChanged();
  }

  return (
    <SettingsSection
      title="Git"
      description="A GitHub personal access token lets Dreamer list and clone your private repositories. Public repositories need no token."
      onSubmit={handleSubmit}
      footer={
        <>
          {hasToken && (
            <AlertDialog
              trigger={
                <Button variant="ghost" icon={Trash2}>
                  Remove token
                </Button>
              }
              title="Remove the git token?"
              description="Private repositories can't be listed or cloned until you add a token again. Public ones keep working."
              confirmLabel="Remove token"
              tone="danger"
              onConfirm={handleRemove}
            />
          )}
          <Button
            type="submit"
            loading={saving}
            disabled={!token.trim()}
            disabledReason={token.trim() ? undefined : "Paste a token first"}
          >
            {hasToken ? "Replace token" : "Save token"}
          </Button>
        </>
      }
    >
      <div id="git" className="flex min-w-0 items-center gap-3 scroll-mt-24">
        <GithubIcon className="size-5 shrink-0 text-text-muted" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span className="text-body-strong text-text">Personal access token</span>
            {hasToken ? <Badge tone="success">Saved</Badge> : <Badge tone="neutral">Not set</Badge>}
          </span>
          <span className="text-caption text-text-subtle">Stored encrypted on this server and never shown again.</span>
        </div>
      </div>
      <TextField
        label={hasToken ? "New token" : "Token"}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={token}
        onChange={(event) => setToken(event.target.value)}
        placeholder="github_pat_… or ghp_…"
        helper={
          <>
            Create one at{" "}
            <a
              href="https://github.com/settings/tokens"
              target="_blank"
              rel="noreferrer"
              className={cn("inline-flex items-center gap-0.5 rounded-chip text-text underline-offset-2 hover:underline", focusRing)}
            >
              github.com/settings/tokens
              <ExternalLink width={11} height={11} strokeWidth={1.75} aria-hidden />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>{" "}
            with read access to repository contents. Templates also need permission to create repositories.
          </>
        }
      />
    </SettingsSection>
  );
}

function PasswordSection() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const newError =
    newPassword.length > 0 && newPassword.length < MIN_PASSWORD_LENGTH
      ? `Use at least ${MIN_PASSWORD_LENGTH} characters.`
      : !newPassword
        ? "Enter a new password."
        : undefined;
  const confirmError = confirmPassword !== newPassword ? "The passwords don't match. Type the same password in both fields." : undefined;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (newError || confirmError) return;
    setSaving(true);
    try {
      await changePassword({ currentPassword: currentPassword || undefined, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setAttempted(false);
    } catch {
      // Reported by the mutation toast.
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      title="Password"
      description="Changing your password signs out every other device."
      onSubmit={handleSubmit}
      footer={
        <Button
          type="submit"
          loading={saving}
          disabled={!newPassword}
          disabledReason={newPassword ? undefined : "Enter a new password first"}
        >
          Change password
        </Button>
      }
    >
      <TextField
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={currentPassword}
        onChange={(event) => setCurrentPassword(event.target.value)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          error={attempted ? newError : undefined}
        />
        <TextField
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          error={attempted && !newError ? confirmError : undefined}
        />
      </div>
    </SettingsSection>
  );
}

function bySession(a: AuthSession, b: AuthSession) {
  if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
  return new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime();
}

function SessionsSection() {
  const { signOutAll } = useSignOut();
  const [sessions, setSessions] = useState<AuthSession[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);

  const reload = useCallback(async () => {
    const data = await authApi.listSessions();
    setSessions(data);
    setError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi
      .listSessions()
      .then((data) => {
        if (cancelled) return;
        setSessions(data);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function retry() {
    setRetrying(true);
    try {
      await reload();
    } catch (err) {
      setError(err);
    } finally {
      setRetrying(false);
    }
  }

  async function handleRevoke(sessionId: string) {
    await revokeSession(sessionId);
    setSessions((prev) => prev?.filter((s) => s.id !== sessionId) ?? null);
  }

  let content: React.ReactNode;
  if (error && !sessions) {
    content = <ErrorCallout title="Couldn't load sessions" error={error} onRetry={() => void retry()} retrying={retrying} />;
  } else if (!sessions) {
    content = (
      <SkeletonGroup label="Loading sessions">
        <Card className="divide-y divide-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="size-4" />
              <div className="flex flex-1 flex-col gap-1">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-4 w-48" />
              </div>
            </div>
          ))}
        </Card>
      </SkeletonGroup>
    );
  } else {
    content = (
      <Card>
        <ul className="divide-y divide-border" aria-label="Active sessions">
          {[...sessions].sort(bySession).map((session) => (
            <SessionRow key={session.id} session={session} onRevoke={() => handleRevoke(session.id)} />
          ))}
        </ul>
      </Card>
    );
  }

  return (
    <SettingsSection
      title="Active sessions"
      description={
        sessions ? (
          <>
            <span className="tabular">{pluralize(sessions.length, "device")}</span>{" "}
            signed in. Revoke any you don&apos;t recognise.
          </>
        ) : (
          "Devices signed in to your account. Revoke any you don't recognise."
        )
      }
      className="pb-0"
      footer={
        <AlertDialog
          trigger={
            <Button icon={LogOut} variant="ghost">
              Sign out everywhere
            </Button>
          }
          title="Sign out everywhere?"
          description="Every device, including this one, is signed out. You'll need to sign in again."
          confirmLabel="Sign out everywhere"
          onConfirm={signOutAll}
        />
      }
    >
      {content}
    </SettingsSection>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={null}>
      <AccountPageContent />
    </Suspense>
  );
}
