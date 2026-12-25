"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { CopyButton } from "@/components/ui/CopyButton";
import { Dialog } from "@/components/ui/Dialog";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { WEBHOOK_DOCS_HREF } from "./channel-meta";

/** The one time a signing secret is on screen: after creating a webhook or rotating its secret. */
export function SigningSecretDialog({ secret, rotated, onClose }: { secret: string; rotated: boolean; onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={rotated ? "New signing secret" : "Signing secret"}
      description="Your server uses it to check that a request really came from Dreamer."
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-2 rounded-control border border-border bg-surface p-3">
          <code className="min-w-0 flex-1 font-mono text-body break-all text-text">{secret}</code>
          <CopyButton value={secret} label="Copy signing secret" />
        </div>
        <Callout tone="warning" title="Copy it now. It won't be shown again.">
          {rotated ? "The old secret has stopped working. Update your server." : "If you lose it, rotate it to get a new one."}
        </Callout>
        <p className="text-body text-text-muted">
          <Link
            href={WEBHOOK_DOCS_HREF}
            target="_blank"
            className={cn("rounded-chip text-text underline underline-offset-2", focusRing)}
          >
            How to verify a webhook
          </Link>
        </p>
      </div>
    </Dialog>
  );
}
