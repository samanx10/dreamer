"use client";

import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { ThemeControl } from "@/components/shell/ThemeControl";
import { ActionsSection } from "./ActionsSection";
import { FeedbackSection } from "./FeedbackSection";
import { FormsSection } from "./FormsSection";
import { NavigationSection } from "./NavigationSection";
import { OverlaysSection } from "./OverlaysSection";
import { StatusSection } from "./StatusSection";
import { ThemeCompare } from "./ThemeCompare";
import { TokensSection } from "./TokensSection";

const SECTIONS = [
  ["themes", "Themes"],
  ["tokens", "Tokens"],
  ["actions", "Buttons"],
  ["forms", "Fields"],
  ["status", "Status"],
  ["feedback", "Feedback"],
  ["overlays", "Overlays"],
  ["navigation", "Navigation"],
] as const;

export function DesignGallery() {
  return (
    <div className="flex flex-col gap-8 pb-16">
      <PageHeader
        title="Design system"
        description="Every primitive in components/ui in every state. Development only; this page returns 404 in production."
        meta={<Badge tone="warning">Dev only</Badge>}
        actions={
          <div className="flex items-center gap-2">
            <span className="text-caption text-text-subtle">Theme</span>
            <ThemeControl />
          </div>
        }
      />
      <nav aria-label="Gallery sections" className="flex flex-wrap gap-x-4 gap-y-1 text-body">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="text-text-muted hover:text-text hover:underline">
            {label}
          </a>
        ))}
      </nav>
      <ThemeCompare />
      <TokensSection />
      <ActionsSection />
      <FormsSection />
      <StatusSection />
      <FeedbackSection />
      <OverlaysSection />
      <NavigationSection />
    </div>
  );
}
