"use client";

import { ArrowUpCircle, Check, CircleStop, Copy, MoreHorizontal, Pin, PinOff, Rocket, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { useCopy } from "@/components/ui/CopyButton";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/Menu";
import { createDeployment, promoteDeployment, rollbackDeployment, setDeploymentPinned, stopDeployment } from "@/lib/dashboard-api";
import type { Deployment } from "@/lib/dashboard-types";
import { useProject } from "@/lib/project-context";
import {
  CancelDescription,
  canPromoteDeployment,
  canStopDeployment,
  isCancelable,
  PromoteDescription,
  rollbackBlockedReason,
  RollbackDescription,
  StopDescription,
} from "./DeploymentActions";

/** Row actions for a deployment. Render it beside the row link, never inside it. */
export function DeploymentMenu({
  projectId,
  deployment,
  isCurrent,
  onChanged,
}: {
  projectId: string;
  deployment: Deployment;
  /** The project's active deployment gets no "Roll back to this" or "Promote". */
  isCurrent: boolean;
  /** Called with the updated deployment after Stop, Promote, Pin or an instant rollback. */
  onChanged?: (updated: Deployment) => void;
}) {
  const router = useRouter();
  const { refreshProject } = useProject();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<"rollback" | "promote" | "stop" | null>(null);
  const { copied, copy } = useCopy();

  const rollbackReason = rollbackBlockedReason(deployment);
  const canStop = canStopDeployment(deployment);
  const cancelable = isCancelable(deployment);
  const showPromote = canPromoteDeployment(deployment) && !isCurrent;

  async function handleRedeploy() {
    setPending(true);
    try {
      const created = await createDeployment(projectId, deployment.branch);
      router.push(`/project/${projectId}/deployments/${created.id}`);
    } catch {
      // Reported by the mutation toast.
      setPending(false);
    }
  }

  async function handleRollback() {
    const { deployment: target, mode } = await rollbackDeployment(deployment.id);
    void refreshProject().catch(() => undefined);
    if (mode === "instant") onChanged?.(target);
    else router.push(`/project/${projectId}/deployments/${target.id}`);
  }

  async function handlePromote() {
    const promoted = await promoteDeployment(deployment.id);
    void refreshProject().catch(() => undefined);
    onChanged?.(promoted);
  }

  async function handleTogglePin() {
    setPending(true);
    try {
      onChanged?.(await setDeploymentPinned(deployment.id, !deployment.isPinned));
    } catch {
      // Reported by the mutation toast.
    } finally {
      setPending(false);
    }
  }

  async function handleStop() {
    const stopped = await stopDeployment(deployment.id);
    onChanged?.(stopped);
  }

  async function handleCopy() {
    if (!deployment.url) return;
    if (await copy(deployment.url)) setTimeout(() => setOpen(false), 700);
  }

  return (
    <>
      <Menu
        open={open}
        onOpenChange={setOpen}
        trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${deployment.slug}`} size="sm" loading={pending} />}
      >
        {showPromote && (
          <MenuItem icon={ArrowUpCircle} onClick={() => setConfirm("promote")}>
            Promote
          </MenuItem>
        )}
        <MenuItem icon={Rocket} onClick={() => void handleRedeploy()} hint={deployment.branch}>
          Redeploy
        </MenuItem>
        {!isCurrent && (
          <MenuItem icon={RotateCcw} onClick={() => setConfirm("rollback")} disabled={Boolean(rollbackReason)} hint={rollbackReason?.short}>
            Roll back to this
          </MenuItem>
        )}
        <MenuItem
          icon={copied ? Check : Copy}
          onClick={() => void handleCopy()}
          disabled={!deployment.url}
          hint={deployment.url ? undefined : "No URL"}
          closeOnClick={false}
        >
          {copied ? "Copied" : "Copy URL"}
        </MenuItem>
        <MenuItem icon={deployment.isPinned ? PinOff : Pin} onClick={() => void handleTogglePin()}>
          {deployment.isPinned ? "Unpin" : "Pin"}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          icon={cancelable ? X : CircleStop}
          tone="danger"
          onClick={() => setConfirm("stop")}
          disabled={!canStop}
          hint={canStop ? undefined : "Not running"}
        >
          {cancelable ? "Cancel" : "Stop"}
        </MenuItem>
      </Menu>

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
