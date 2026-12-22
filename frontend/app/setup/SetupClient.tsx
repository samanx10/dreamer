"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useAuth } from "../providers";
import { describeApiError, getErrorRequestId } from "@/lib/dashboard-api";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthTextField, PasswordField, PasswordStrength } from "@/components/auth/AuthFields";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { FullPageSpinner } from "@/components/ui/FullPageSpinner";
import { GuestOnly } from "@/components/auth/GuestOnly";

/**
 * One-time admin account creation: the whole sign-up story of a self-hosted
 * Dreamer. POST /api/auth/setup succeeds only once, so anyone landing here
 * afterwards (a second tab, a reload) is sent to sign in.
 */
function SetupForm() {
  const router = useRouter();
  const { setup, setupComplete } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorRequestId, setErrorRequestId] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    // Not while submitting: our own setup() flips this to true, and then
    // <GuestOnly> takes the new admin to the dashboard instead.
    if (setupComplete === true && !submitting) router.replace("/login");
  }, [setupComplete, submitting, router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorRequestId(undefined);
    setSubmitting(true);

    try {
      await setup(name, email, password);
    } catch (err) {
      setError(describeApiError(err, "Something went wrong. Please try again."));
      setErrorRequestId(getErrorRequestId(err));
      setSubmitting(false);
    }
  }

  if (setupComplete === null) return <FullPageSpinner label="Dreaming" />;

  return (
    <AuthShell
      title="Set up your server"
      description="Create the admin account. This runs once per install: whoever fills it in owns this Dreamer."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <AuthTextField
          label="Name"
          name="name"
          autoComplete="name"
          required
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ada Lovelace"
        />
        <AuthTextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
        <PasswordField
          label="Password"
          name="new-password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          helper={password ? undefined : "At least 8 characters."}
        />
        <PasswordStrength value={password} />

        {error && <Callout tone="danger" title={error} requestId={errorRequestId} />}

        <Button type="submit" variant="primary" size="lg" loading={submitting} iconRight={ArrowRight} className="mt-1 w-full">
          Create admin account
        </Button>
      </form>
    </AuthShell>
  );
}

export default function SetupClient() {
  return (
    <GuestOnly>
      <SetupForm />
    </GuestOnly>
  );
}
