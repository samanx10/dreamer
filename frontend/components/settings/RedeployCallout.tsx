"use client";

import { Rocket } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { createDeployment } from "@/lib/dashboard-api";

/**
 * Shown after a change that only takes effect on the next deployment
 * (build settings, production branch, environment variables). Replaces the
 * old floating "Want to redeploy?" popup that vanished after 10 seconds.
 */
export function RedeployCallout({
  projectId,
  title,
  children,
  onDismiss,
}: {
  projectId: string;
  title: string;
  children: ReactNode;
  onDismiss: () => void;
}) {
  const router = useRouter();
  const [deploying, setDeploying] = useState(false);

  async function handleRedeploy() {
    setDeploying(true);
    try {
      const deployment = await createDeployment(projectId);
      router.push(`/project/${projectId}/deployments/${deployment.id}`);
    } catch {
      // Reported by the mutation toast.
      setDeploying(false);
    }
  }

  return (
    <Callout
      tone="info"
      title={title}
      action={
        <>
          <Button size="sm" icon={Rocket} loading={deploying} onClick={() => void handleRedeploy()}>
            Redeploy now
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss} disabled={deploying}>
            Later
          </Button>
        </>
      }
    >
      {children}
    </Callout>
  );
}
