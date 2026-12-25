"use client";

import { Check, Copy, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Mascot } from "@/components/mascot/Mascot";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { useCopy } from "@/components/ui/CopyButton";
import { Dialog } from "@/components/ui/Dialog";
import { createApiToken, type ApiToken, type TokenGrant } from "@/lib/api-tokens";
import { MONTAGES } from "@/lib/mascot/montages";
import { DEPLOY_SCOPES, grantProblems, TokenGrantFields } from "./TokenGrantFields";

const EMPTY: TokenGrant = { name: "", scopes: DEPLOY_SCOPES, expiresInDays: 90 };

/** Create a token, then show it once. The token lives in this component's state and is gone when the dialog closes. */
export function CreateTokenDialog({ onCreated }: { onCreated: (token: ApiToken) => void }) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [grant, setGrant] = useState(EMPTY);
  const [attempted, setAttempted] = useState(false);
  const [creating, setCreating] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [everCopied, setEverCopied] = useState(false);
  const [closeWarned, setCloseWarned] = useState(false);
  const { copied, copy } = useCopy();

  function handleOpenChange(next: boolean) {
    if (next) {
      setGrant(EMPTY);
      setAttempted(false);
      setToken(null);
      setEverCopied(false);
      setCloseWarned(false);
    } else {
      if (creating) return;
      // A stray click outside must not lose a token that can't be shown again.
      if (token && !everCopied && !closeWarned) {
        setCloseWarned(true);
        return;
      }
    }
    setOpen(next);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    const problems = grantProblems(grant);
    if (problems.name || problems.scopes) return;
    setCreating(true);
    try {
      const created = await createApiToken({ ...grant, name: grant.name.trim() });
      setToken(created.token);
      onCreated(created.apiToken);
    } catch {
      // Reported by the mutation toast.
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy() {
    if (token && (await copy(token))) {
      setEverCopied(true);
      setCloseWarned(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      trigger={<Button icon={Plus}>Create token</Button>}
      title={token ? "Copy your token" : "Create an API token"}
      description={
        token ? "This is the only time it's shown. Store it like a password." : "For CI and scripts. It acts as you, within the permissions below."
      }
      footer={
        token ? (
          <Button variant={everCopied ? "primary" : "secondary"} onClick={() => handleOpenChange(false)}>
            {closeWarned ? "Close without copying" : "Done"}
          </Button>
        ) : (
          <>
            <Button variant="ghost" disabled={creating} onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form={formId} variant="primary" loading={creating}>
              Create token
            </Button>
          </>
        )
      }
    >
      {token ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            {/* Oppy doesn't peek at secrets. */}
            <Mascot
              size={44}
              paper="var(--surface-raised)"
              lookAway={!everCopied}
              expression={everCopied ? undefined : "timide"}
              montage={everCopied ? MONTAGES.wink : MONTAGES.ambient}
            />
            <code className="min-w-0 flex-1 select-all break-all rounded-control border border-border bg-surface px-2.5 py-2 font-mono text-body text-text">
              {token}
            </code>
          </div>
          <Button variant={everCopied ? "secondary" : "primary"} icon={copied ? Check : Copy} onClick={() => void handleCopy()} className="w-full">
            {copied ? "Copied" : "Copy token"}
          </Button>
          <span className="sr-only" aria-live="polite">
            {copied ? "Token copied" : ""}
          </span>
          {closeWarned && (
            <Callout tone="warning" title="You haven't copied it">
              If you close now, you&apos;ll have to create another one.
            </Callout>
          )}
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} noValidate>
          <TokenGrantFields
            grant={grant}
            onChange={setGrant}
            showProblems={attempted}
            nameHelper="Where you'll use it, such as GitHub Actions."
            autoFocus
          />
        </form>
      )}
    </Dialog>
  );
}
