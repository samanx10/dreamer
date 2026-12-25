"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useAuth } from "../providers";
import { describeApiError, getErrorRequestId } from "@/lib/dashboard-api";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthTextField, PasswordField } from "@/components/auth/AuthFields";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Skeleton } from "@/components/ui/Skeleton";
import { GuestOnly } from "@/components/auth/GuestOnly";

const ERROR_MESSAGES: Record<string, string> = {
  session_failed: "We couldn't restore your session. Please sign in again.",
};

const LAST_EMAIL_KEY = "dreamer-last-email";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, setupComplete } = useAuth();

  const queryError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    queryError ? ERROR_MESSAGES[queryError] ?? "Something went wrong. Please try again." : null
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorRequestId, setErrorRequestId] = useState<string | undefined>(undefined);

  // No admin account exists yet: this is a fresh install.
  useEffect(() => {
    if (setupComplete === false) router.replace("/setup");
  }, [setupComplete, router]);

  // Remember the last email on this device so only the password needs typing.
  useEffect(() => {
    // Read after hydration (the server can't see localStorage), in a task so it never blocks paint.
    const id = setTimeout(() => {
      const last = window.localStorage.getItem(LAST_EMAIL_KEY);
      if (last) setEmail((current) => current || last);
    }, 0);
    return () => clearTimeout(id);
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorRequestId(undefined);
    setSubmitting(true);

    try {
      await login(email, password);
      window.localStorage.setItem(LAST_EMAIL_KEY, email);
      // <GuestOnly> sees the new session and sends them on to ?redirect=.
    } catch (err) {
      setError(describeApiError(err, "Something went wrong. Please try again."));
      setErrorRequestId(getErrorRequestId(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <AuthTextField
        label="Email"
        type="email"
        name="email"
        autoComplete="username email"
        required
        autoFocus={!email}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
      />

      <PasswordField
        label="Password"
        name="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />

      {error && <Callout tone="danger" title={error} requestId={errorRequestId} />}

      <Button type="submit" variant="primary" size="lg" loading={submitting} iconRight={ArrowRight} className="mt-1 w-full">
        Sign in
      </Button>
    </form>
  );
}

// Same outer shape as the real form so hydration swaps content in place,
// per Next's guidance on useSearchParams + Suspense.
function LoginSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-[58px] w-full" />
      <Skeleton className="h-[58px] w-full" />
      <Skeleton className="h-9 w-full" />
    </div>
  );
}

export default function LoginClient() {
  return (
    <GuestOnly>
      <AuthShell
        title="Welcome back"
        description="Sign in to deploy, roll back and watch your projects."
        footer={
          <>
            Forgot your password? Run <code className="font-mono text-caption text-text">scripts/reset-admin-password.ts</code>{" "}
            on the server. The README&apos;s troubleshooting section shows how.
          </>
        }
      >
        <Suspense fallback={<LoginSkeleton />}>
          <LoginForm />
        </Suspense>
      </AuthShell>
    </GuestOnly>
  );
}
