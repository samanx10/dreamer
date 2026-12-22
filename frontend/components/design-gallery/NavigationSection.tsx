"use client";

import { Rocket } from "lucide-react";
import { useState } from "react";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { Button } from "@/components/ui/Button";
import { Card, CardLink } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusPill } from "@/components/ui/StatusPill";
import { TabNav, Tabs, TabsPanel } from "@/components/ui/Tabs";
import { GallerySection, Specimen, SpecimenGrid } from "./GallerySection";

type Filter = "all" | "deployed";
type Range = "24h" | "7d" | "30d";
type Section = "build" | "runtime";

export function NavigationSection() {
  const [filter, setFilter] = useState<Filter>("all");
  const [range, setRange] = useState<Range>("7d");
  const [section, setSection] = useState<Section>("build");

  return (
    <GallerySection id="navigation" title="Navigation and layout">
      <PageHeader
        title="Deployments"
        description="Every build of this project, newest first."
        level={2}
        meta={
          <>
            <span>main</span>
            <span className="tabular">128 deployments</span>
          </>
        }
        actions={
          <Button variant="primary" icon={Rocket}>
            Deploy
          </Button>
        }
      />
      <SpecimenGrid>
        <Specimen label="Breadcrumbs (last two segments below lg)" className="sm:col-span-2 lg:col-span-3">
          <Breadcrumbs
            items={[
              { label: "Projects", href: "/dashboard" },
              { label: "storefront", href: "/dashboard" },
              { label: "Deployments", href: "/dashboard" },
              { label: "storefront-a1b2c3d", mono: true },
            ]}
          />
        </Specimen>
        <Specimen label="Tabs, segmented (filters)">
          <Tabs<Filter>
            aria-label="Project filter"
            variant="segmented"
            value={filter}
            onValueChange={setFilter}
            items={[
              { value: "all", label: "All", count: 12 },
              { value: "deployed", label: "Deployed", count: 9 },
            ]}
          />
          <Tabs<Range>
            aria-label="Range"
            variant="segmented"
            value={range}
            onValueChange={setRange}
            items={[
              { value: "24h", label: "24h" },
              { value: "7d", label: "7 days" },
              { value: "30d", label: "30 days" },
            ]}
          />
        </Specimen>
        <Specimen label="Tabs, underline (with panels)" className="sm:col-span-2">
          <Tabs<Section>
            aria-label="Log source"
            value={section}
            onValueChange={setSection}
            className="w-full"
            items={[
              { value: "build", label: "Build logs" },
              { value: "runtime", label: "Runtime logs" },
            ]}
          >
            <TabsPanel value="build" className="pt-3 text-body text-text-muted">
              Build output streams here while the deployment runs.
            </TabsPanel>
            <TabsPanel value="runtime" className="pt-3 text-body text-text-muted">
              Runtime output appears once the deployment is live.
            </TabsPanel>
          </Tabs>
        </Specimen>
        <Specimen label="TabNav (route sections, mobile)" className="sm:col-span-2 lg:col-span-3">
          <TabNav
            aria-label="Example sections"
            className="w-full"
            items={[
              { href: "/dashboard/_design", label: "Overview", active: true },
              { href: "/dashboard/_design#forms", label: "Deployments", active: false },
              { href: "/dashboard/_design#status", label: "Metrics", active: false },
              { href: "/dashboard/_design#overlays", label: "Settings", active: false },
            ]}
          />
        </Specimen>
        <Specimen label="Card / CardLink (whole card is one link)" className="sm:col-span-2 lg:col-span-3">
          <div className="grid w-full gap-4 sm:grid-cols-2">
            <Card className="p-4">
              <p className="text-body-strong">Static card</p>
              <p className="text-caption text-text-subtle">For an independent object. Never nested.</p>
            </Card>
            <CardLink href="/dashboard" className="flex flex-col gap-2 p-4">
              <span className="flex items-center justify-between gap-2">
                <span className="text-body-strong">storefront</span>
                <StatusPill status="BUILDING" />
              </span>
              <span className="font-mono text-caption text-text-subtle">storefront.example.dev</span>
            </CardLink>
          </div>
        </Specimen>
      </SpecimenGrid>
    </GallerySection>
  );
}
