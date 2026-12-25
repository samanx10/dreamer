"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Button } from "@/components/ui/Button";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { rollbackDeployment } from "@/lib/dashboard-api";
import type { Deployment } from "@/lib/dashboard-types";
import { RollbackDescription, rollbackBlockedReason } from "./DeploymentActions";
import { firstLine, shortHash } from "./deployment-display";

/** The newest deployment older than the live one that can take over without a rebuild. */
export function previousInstantTarget(deployments: Deployment[], active: Deployment): Deployment | null {
  return (
    deployments.find((d) => d.createdAt < active.createdAt && d.instantRollbackAvailable && !rollbackBlockedReason(d)) ?? null
  );
}

/** One-step instant rollback from the overview. Disabled, with the reason, when nothing older can take over. */
export function RollbackButton({ target, onRolledBack }: { target: Deployment | null; onRolledBack: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={RotateCcw}
        disabled={!target}
        disabledReason={target ? undefined : "No earlier deployment is ready to take over"}
        onClick={() => setOpen(true)}
      >
        Roll back
      </Button>
      {target && (
        <AlertDialog
          open={open}
          onOpenChange={setOpen}
          tone="default"
          title="Roll back to the previous deployment?"
          description={<RollbackDescription deployment={target} />}
          confirmLabel="Roll back"
          onConfirm={async () => {
            await rollbackDeployment(target.id);
            onRolledBack();
          }}
        >
          <div className="flex min-w-0 flex-col gap-1 rounded-card border border-border px-3 py-2">
            <span className="truncate text-body text-text">{firstLine(target.commitMessage) ?? "No commit message"}</span>
            <span className="flex min-w-0 items-center gap-2 text-caption text-text-subtle">
              <span className="shrink-0 font-mono">{shortHash(target.commitHash)}</span>
              {target.commitAuthor && <span className="truncate">by {target.commitAuthor}</span>}
              <RelativeTime date={target.deployedAt ?? target.createdAt} prefix="deployed" className="shrink-0" />
            </span>
          </div>
        </AlertDialog>
      )}
    </>
  );
}
