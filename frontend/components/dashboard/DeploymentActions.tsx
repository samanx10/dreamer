"use client";

import { ArrowUpCircle, CircleStop, Rocket, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Button } from "@/components/ui/Button";
import { MenuItem, MenuSeparator } from "@/components/ui/Menu";
import { SplitButton } from "@/components/ui/SplitButton";
import { createDeployment, promoteDeployment, rollbackDeployment, stopDeployment } from "@/lib/dashboard-api";
import { NON_STOPPABLE_STATUSES, ROLLBACK_TARGET_STATUSES } from "@/lib/dashboard-types";
import type { Deployment } from "@/lib/dashboard-types";
import { useProject } from "@/lib/project-context";
import { shortHash } from "./deployment-display";

/** Mirrors the API rules: only RUNNING, READY or STOPPED deployments with a recorded commit can be rolled back to. */
export function rollbackBlockedReason(deployment: Deployment): { short: string; full: string } | null {
  if (!deployment.commitHash) return { short: "No commit", full: "This deployment has no recorded commit to rebuild" };
  if (!ROLLBACK_TARGET_STATUSES.includes(deployment.status)) {
    return { short: "Not available", full: "Only live, ready or stopped deployments can be rolled back to" };
  }
  return null;
}

/** Promote is instant only: a READY deployment whose output still exists. */
export function canPromoteDeployment(deployment: Deployment): boolean {
  return deployment.status === "READY" && deployment.instantRollbackAvailable;
}

export function canStopDeployment(deployment: Deployment): boolean {
  return !NON_STOPPABLE_STATUSES.includes(deployment.status);
}

export function RollbackDescription({ deployment }: { deployment: Deployment }) {
  if (deployment.instantRollbackAvailable) {
    return (
      <>
        Traffic switches to <span className="font-mono text-text">{deployment.slug}</span> right away, using its existing
        build output. Nothing is rebuilt.
      </>
    );
  }
  return (
    <>
      This rebuilds commit <span className="font-mono text-text">{shortHash(deployment.commitHash)}</span> from{" "}
      <span className="font-mono text-text">{deployment.branch}</span>{" "}
      as a new deployment with fresh build logs. It doesn&apos;t reuse this deployment&apos;s build output.
    </>
  );
}

export function PromoteDescription({ deployment }: { deployment: Deployment }) {
  return (
    <>
      Traffic switches to <span className="font-mono text-text">{deployment.slug}</span> right away. The current
      deployment stays ready to roll back to.
    </>
  );
}

export function StopDescription() {
  return <>It goes offline immediately and visitors see it stop responding. You can redeploy or roll back afterwards.</>;
}

/** Stopping a QUEUED or LAUNCHING deployment cancels it before it builds (same endpoint), so it reads "Cancel". */
export function isCancelable(deployment: Deployment): boolean {
  return deployment.status === "QUEUED" || deployment.status === "LAUNCHING";
}

export function CancelDescription() {
  return <>Its build never started. Canceling takes it out of the queue; nothing that is live changes.</>;
}

/** Header actions on the deployment page: [Redeploy | ▾], the menu holding Promote, Roll back and Stop or Cancel. */
export function DeploymentActions({
  deployment,
  projectId,
  isCurrent,
  onStopped,
}: {
  deployment: Deployment;
  projectId: string;
  /** The project's active deployment: rolling back to it would be a no-op, so it has no Roll back. */
  isCurrent: boolean;
  /** Called with the updated deployment after Stop, Promote or an instant rollback. */
  onStopped: (updated: Deployment) => void;
}) {
  const router = useRouter();
  const { refreshProject } = useProject();
  const [redeploying, setRedeploying] = useState(false);
  const [confirm, setConfirm] = useState<"rollback" | "promote" | "stop" | null>(null);
  const rollbackReason = rollbackBlockedReason(deployment);
  const canStop = canStopDeployment(deployment);
  const canPromote = canPromoteDeployment(deployment);

  async function handleRedeploy() {
    setRedeploying(true);
    try {
      const created = await createDeployment(projectId, deployment.branch);
      router.push(`/project/${projectId}/deployments/${created.id}`);
    } catch {
      // Reported by the mutation toast.
      setRedeploying(false);
    }
  }

  async function handleRollback() {
    const { deployment: target, mode } = await rollbackDeployment(deployment.id);
    // The active deployment moves; refresh it so Roll back hides on the new one.
    void refreshProject().catch(() => undefined);
    if (mode === "instant" && target.id === deployment.id) onStopped(target);
    else router.push(`/project/${projectId}/deployments/${target.id}`);
  }

  async function handlePromote() {
    const promoted = await promoteDeployment(deployment.id);
    void refreshProject().catch(() => undefined);
    onStopped(promoted);
  }

  async function handleStop() {
    onStopped(await stopDeployment(deployment.id));
  }

  const cancelable = isCancelable(deployment);
  const showRollback = !isCurrent;
  const showPromote = canPromote && !isCurrent;
  const hasMenu = showRollback || showPromote;
  const stopIcon = cancelable ? X : CircleStop;
  const stopLabel = cancelable ? "Cancel" : "Stop";

  return (
    <>
      {hasMenu ? (
        <SplitButton
          variant="primary"
          size="sm"
          icon={Rocket}
          loading={redeploying}
          onClick={() => void handleRedeploy()}
          menuLabel="More deployment actions"
          menu={
            <>
              {showPromote && (
                <MenuItem icon={ArrowUpCircle} onClick={() => setConfirm("promote")}>
                  Promote
                </MenuItem>
              )}
              {showRollback && (
                <MenuItem
                  icon={RotateCcw}
                  onClick={() => setConfirm("rollback")}
                  disabled={Boolean(rollbackReason)}
                  hint={rollbackReason?.short}
                >
                  Roll back to this
                </MenuItem>
              )}
              {canStop && (
                <>
                  {(showRollback || showPromote) && <MenuSeparator />}
                  <MenuItem icon={stopIcon} tone="danger" onClick={() => setConfirm("stop")}>
                    {stopLabel}
                  </MenuItem>
                </>
              )}
            </>
          }
        >
          Redeploy
        </SplitButton>
      ) : (
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" icon={Rocket} loading={redeploying} onClick={() => void handleRedeploy()}>
            Redeploy
          </Button>
          {canStop && (
            <Button variant="secondary" size="sm" icon={stopIcon} onClick={() => setConfirm("stop")}>
              {stopLabel}
            </Button>
          )}
        </div>
      )}

      <AlertDialog
        open={confirm === "rollback"}
        onOpenChange={(next) => !next && setConfirm(null)}
        tone="default"
        title="Roll back to this deployment?"
        description={<RollbackDescription deployment={deployment} />}
        confirmLabel="Roll back"
        onConfirm={handleRollback}
      />
      <AlertDialog
        open={confirm === "promote"}
        onOpenChange={(next) => !next && setConfirm(null)}
        tone="default"
        title={`Promote ${deployment.slug}?`}
        description={<PromoteDescription deployment={deployment} />}
        confirmLabel="Promote"
        onConfirm={handlePromote}
      />
      <AlertDialog
        open={confirm === "stop"}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={cancelable ? `Cancel ${deployment.slug}?` : `Stop ${deployment.slug}?`}
        description={cancelable ? <CancelDescription /> : <StopDescription />}
        confirmLabel={cancelable ? "Cancel deployment" : "Stop deployment"}
        cancelLabel={cancelable ? "Keep it" : undefined}
        onConfirm={handleStop}
      />
    </>
  );
}
