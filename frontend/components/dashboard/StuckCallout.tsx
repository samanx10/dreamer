"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { stopDeployment } from "@/lib/dashboard-api";
import type { Deployment } from "@/lib/dashboard-types";
import { formatElapsed } from "@/lib/format";

/** A deployment that waited past the limit without a build behind it: say so, and offer the way out. */
export function StuckCallout({
  deployment,
  waitedMs,
  onCanceled,
}: {
  deployment: Deployment;
  waitedMs: number;
  onCanceled: (updated: Deployment) => void;
}) {
  const [canceling, setCanceling] = useState(false);

  // No confirmation: no build is running, so there is nothing to lose.
  async function handleCancel() {
    setCanceling(true);
    try {
      onCanceled(await stopDeployment(deployment.id));
    } catch {
      // Reported by the mutation toast.
    } finally {
      setCanceling(false);
    }
  }

  return (
    <Callout
      tone="warning"
      title="This deployment is stuck"
      action={
        <Button variant="secondary" size="sm" icon={X} loading={canceling} onClick={() => void handleCancel()}>
          Cancel deployment
        </Button>
      }
    >
      It has waited {formatElapsed(waitedMs)} and its build never started. Cancel it, then deploy again.
    </Callout>
  );
}
