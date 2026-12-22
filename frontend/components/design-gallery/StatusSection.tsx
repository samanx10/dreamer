"use client";

import { Avatar } from "@/components/ui/Avatar";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { StatusPill } from "@/components/ui/StatusPill";
import { ALL_DEPLOYMENT_STATUSES } from "@/lib/deployment-status";
import { GallerySection, Specimen, SpecimenGrid } from "./GallerySection";

const TONES: BadgeTone[] = ["neutral", "accent", "success", "warning", "danger"];

// Fixed offsets so the specimens read the same on every visit.
const MINUTE = 60_000;

export function StatusSection() {
  // Captured once per mount; RelativeTime refreshes itself each minute.
  const base = new Date("2026-12-21T12:00:00Z").getTime();

  return (
    <GallerySection
      id="status"
      title="Status and data"
      description="The status light pulses while a deployment is in progress, is steady when settled and hollow when stopped or canceled."
    >
      <div className="flex flex-col gap-3">
        <span className="text-caption text-text-subtle">StatusPill, every DeploymentStatus (pill and plain)</span>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-4">
          {ALL_DEPLOYMENT_STATUSES.map((status) => (
            <div key={status} className="flex items-center justify-between gap-2 border-b border-border py-1.5">
              <span className="font-mono text-caption text-text-subtle">{status}</span>
              <span className="flex items-center gap-3">
                <StatusPill status={status} />
                <StatusPill status={status} variant="plain" />
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 border-b border-border py-1.5">
            <span className="font-mono text-caption text-text-subtle">RUNNING, not current</span>
            <StatusPill status="RUNNING" isCurrent={false} />
          </div>
        </div>
      </div>
      <SpecimenGrid>
        <Specimen label="Badge tones">
          {TONES.map((tone) => (
            <Badge key={tone} tone={tone}>
              {tone}
            </Badge>
          ))}
        </Specimen>
        <Specimen label="Badge mono / outline">
          <Badge mono>PRODUCTION</Badge>
          <Badge mono>a1b2c3d</Badge>
          <Badge outline>This device</Badge>
        </Specimen>
        <Specimen label="Avatar (initials on a neutral fill)">
          <Avatar name="Ada Lovelace" />
          <Avatar name="grace@example.dev" />
          <Avatar name="Linus" size="sm" />
        </Specimen>
        <Specimen label="RelativeTime (hover for the absolute time)">
          <RelativeTime date={new Date(base - 3 * MINUTE)} className="text-body text-text-muted" />
          <RelativeTime date={new Date(base - 26 * 60 * MINUTE)} prefix="Deployed" className="text-body text-text-muted" />
        </Specimen>
      </SpecimenGrid>
    </GallerySection>
  );
}
