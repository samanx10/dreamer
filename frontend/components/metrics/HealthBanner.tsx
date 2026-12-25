import type { ReactNode } from "react";
import { Mascot } from "@/components/mascot/Mascot";
import { Card } from "@/components/ui/Card";
import type { SiteHealth } from "@/lib/dashboard-types";
import type { StateId } from "@/lib/mascot/engine/states";
import { describeHealth } from "@/lib/metrics-view";
import { cn } from "@/lib/utils";

const LOOK: Record<SiteHealth["status"], { box?: string; ink: string; oppy: StateId; face?: string }> = {
  healthy: { ink: "text-text", oppy: "idle", face: "heureux" },
  degraded: { box: "border-warning/30 bg-warning-subtle", ink: "text-warning", oppy: "exclaim" },
  failing: { box: "border-danger/30 bg-danger-subtle", ink: "text-danger", oppy: "alert" },
  quiet: { ink: "text-text-muted", oppy: "idle", face: "attentif" },
  // The sleep state only reads in motion (a bouncing dot), so asleep is a face here.
  idle: { ink: "text-text-subtle", oppy: "idle", face: "somnolent" },
  offline: { ink: "text-text-subtle", oppy: "idle", face: "somnolent" },
};

/** The page's first line: is the site healthy right now? The corner Oppy reacts; this one holds still. */
export function HealthBanner({ health, action }: { health: SiteHealth; action?: ReactNode }) {
  const { box, ink, oppy, face } = LOOK[health.status];
  const { title, detail } = describeHealth(health);
  return (
    <Card role="status" className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 p-4", box)}>
      <Mascot frozen state={oppy} expression={face} size={44} className={cn("shrink-0", ink)} paper="var(--color-surface)" />
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
        <h3 className="flex items-center gap-2 text-title-sm text-text">
          {title}
          {health.status === "healthy" && <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />}
        </h3>
        <p className="text-body text-text-muted">{detail}</p>
      </div>
      {action}
    </Card>
  );
}
