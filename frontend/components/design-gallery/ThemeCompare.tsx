"use client";

import { Rocket } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Input } from "@/components/ui/Input";
import { StatusPill } from "@/components/ui/StatusPill";
import type { DeploymentStatus } from "@/lib/dashboard-types";
import { GallerySection } from "./GallerySection";

const STATUSES: DeploymentStatus[] = ["QUEUED", "BUILDING", "RUNNING", "STOPPED", "FAILED"];

function Panel({ theme }: { theme: "dark" | "light" }) {
  return (
    // Tokens cascade from the nearest [data-theme], so a nested panel renders the other theme.
    <div data-theme={theme} className="flex flex-col gap-4 rounded-card border border-border bg-bg p-4 text-text">
      <div className="flex items-center justify-between gap-2">
        <span className="text-body-strong capitalize">{theme}</span>
        <Badge mono>data-theme=&quot;{theme}&quot;</Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((status) => (
          <StatusPill key={status} status={status} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={Rocket}>
          Deploy
        </Button>
        <Button>Redeploy</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="danger">Delete</Button>
      </div>
      <Input aria-label={`Sample input, ${theme}`} placeholder="DATABASE_URL" mono />
      <Input aria-label={`Sample invalid input, ${theme}`} defaultValue="1-invalid-key" mono invalid />
      <Callout tone="danger" title="Build failed" requestId="req_7f3c2a91">
        npm run build exited with code 1.
      </Callout>
      <Callout tone="warning" title="Auto-deploy is off" />
    </div>
  );
}

export function ThemeCompare() {
  return (
    <GallerySection id="themes" title="Light and dark, side by side" description="Same components, both token sets, independent of the theme switch.">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel theme="dark" />
        <Panel theme="light" />
      </div>
    </GallerySection>
  );
}
