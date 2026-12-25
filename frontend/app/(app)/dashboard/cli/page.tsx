"use client";

import { SquareTerminal } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/app/providers";
import { DEPLOY_SCOPES, grantProblems, TokenGrantFields } from "@/components/account/TokenGrantFields";
import { useOppy } from "@/components/mascot/mascot-context";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { approveCliLogin, denyCliLogin, getCliLoginRequest, type CliLoginRequest, type TokenGrant } from "@/lib/api-tokens";
import { ApiError, describeApiError } from "@/lib/api-error";

const CODE_LENGTH = 8;

/** "abcd efgh" -> "ABCD-EFGH", as the terminal shows it. */
function formatCode(input: string): string {
  const letters = input.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);
  return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
}

type Step =
  | { name: "code" }
  | { name: "review"; code: string; request: CliLoginRequest }
  | { name: "done"; approved: boolean; deviceName: string };

/** Where `dreamer login` sends you. The code is typed, not taken from the URL: see docs/playbook/api-tokens-and-cli.md. */
export default function CliLoginPage() {
  const [step, setStep] = useState<Step>({ name: "code" });

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      <PageHeader title="Sign in to the CLI" description="Connect the dreamer command on your computer to this account." />
      {step.name === "code" && <CodeStep onFound={(code, request) => setStep({ name: "review", code, request })} />}
      {step.name === "review" && (
        <ReviewStep
          code={step.code}
          request={step.request}
          onAnswered={(approved) => setStep({ name: "done", approved, deviceName: step.request.deviceName })}
          onRestart={() => setStep({ name: "code" })}
        />
      )}
      {step.name === "done" &&
        (step.approved ? (
          <Callout
            tone="success"
            title={`${step.deviceName} is signed in`}
            action={
              <ButtonLink size="sm" href="/dashboard/account#tokens">
                Manage tokens
              </ButtonLink>
            }
          >
            Go back to your terminal. You can close this page.
          </Callout>
        ) : (
          <Callout title="Sign-in refused">Nothing was given access. If you didn&apos;t start this, there&apos;s nothing else to do.</Callout>
        ))}
    </div>
  );
}

function CodeStep({ onFound }: { onFound: (code: string, request: CliLoginRequest) => void }) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const code = input.replace("-", "");
    if (code.length < CODE_LENGTH) {
      setError(`The code has ${CODE_LENGTH} characters.`);
      return;
    }
    setChecking(true);
    try {
      onFound(code, await getCliLoginRequest(code));
    } catch (err) {
      setError(
        err instanceof ApiError && (err.code === "CLI_LOGIN_NOT_FOUND" || err.code === "VALIDATION_ERROR")
          ? "That code isn't valid, or it expired. Check it, or run dreamer login again."
          : describeApiError(err, "Couldn't check the code. Try again."),
      );
      setChecking(false);
    }
  }

  return (
    <Card>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 p-5">
        <TextField
          label="Code from your terminal"
          helper="Run dreamer login and type the code it prints. Never enter a code someone sent you."
          error={error}
          value={input}
          onChange={(event) => {
            setInput(formatCode(event.target.value));
            setError(undefined);
          }}
          mono
          placeholder="XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
        />
        <Button type="submit" variant="primary" loading={checking} className="self-end">
          Continue
        </Button>
      </form>
    </Card>
  );
}

function ReviewStep({
  code,
  request,
  onAnswered,
  onRestart,
}: {
  code: string;
  request: CliLoginRequest;
  onAnswered: (approved: boolean) => void;
  onRestart: () => void;
}) {
  const { user } = useAuth();
  const oppy = useOppy();
  const [grant, setGrant] = useState<TokenGrant>({ name: request.deviceName, scopes: [...DEPLOY_SCOPES, "env:read"], expiresInDays: 90 });
  const [attempted, setAttempted] = useState(false);
  const [pending, setPending] = useState<"approve" | "deny" | null>(null);

  async function answer(kind: "approve" | "deny") {
    setPending(kind);
    try {
      if (kind === "approve") await approveCliLogin(code, { ...grant, name: grant.name.trim() });
      else await denyCliLogin(code);
      if (kind === "approve") oppy.play("wink");
      onAnswered(kind === "approve");
    } catch (err) {
      // Reported by the mutation toast.
      setPending(null);
      if (err instanceof ApiError && err.code === "CLI_LOGIN_NOT_FOUND") onRestart();
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    const problems = grantProblems(grant);
    if (!problems.name && !problems.scopes) void answer("approve");
  }

  return (
    <Card>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5 p-5">
        <div className="flex items-start gap-3">
          <SquareTerminal width={20} height={20} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-text-muted" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="break-words text-title-sm text-text">{request.deviceName} wants to sign in</h2>
            <p className="break-words text-body text-text-muted">
              It will act as <span className="text-text">{user?.email}</span>, within the permissions below.
            </p>
            <p className="flex flex-wrap gap-x-2 text-caption text-text-subtle">
              <span className="font-mono">{request.ipAddress ?? "Unknown address"}</span>
              <span aria-hidden>·</span>
              <RelativeTime date={request.requestedAt} prefix="Asked" />
            </p>
          </div>
        </div>
        {!request.sameAddress && (
          <Callout tone="warning" title="This request comes from another network">
            That&apos;s normal for a server or a VPN. If you didn&apos;t just run dreamer login yourself, refuse it.
          </Callout>
        )}
        <TokenGrantFields grant={grant} onChange={setGrant} showProblems={attempted} nameHelper="How it appears in Account, where you can revoke it." />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" loading={pending === "deny"} disabled={pending === "approve"} onClick={() => void answer("deny")}>
            Refuse
          </Button>
          <Button type="submit" variant="primary" loading={pending === "approve"} disabled={pending === "deny"}>
            Approve
          </Button>
        </div>
      </form>
    </Card>
  );
}
