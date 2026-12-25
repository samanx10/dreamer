"use client";

import { BuildSection } from "@/components/settings/BuildSection";
import { DeployButtonSection } from "@/components/settings/DeployButtonSection";
import { DangerZoneSection } from "@/components/settings/DangerZoneSection";
import { GeneralSection } from "@/components/settings/GeneralSection";
import { GitSection } from "@/components/settings/GitSection";
import { PageHeader } from "@/components/ui/PageHeader";

export default function ProjectSettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader level={2} title="Settings" description="Each section saves on its own." />
      <div className="flex flex-col">
        <GeneralSection />
        <BuildSection />
        <GitSection />
        <DeployButtonSection />
        <DangerZoneSection />
      </div>
    </div>
  );
}
