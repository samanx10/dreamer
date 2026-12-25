import type { ReactNode } from "react";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import type { DetectedBuildConfig } from "@/lib/dashboard-types";

export interface BuildPreviewValues {
  framework: string;
  /** What gave the framework away ("vite.config.js"), when it was detected. */
  detectedVia?: string | null;
  installCommand: string;
  buildCommand: string;
  outputDirectory: string;
}

function Row({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-body text-text-muted">{label}</dt>
      <dd className={mono ? "break-words font-mono text-body text-text" : "text-body text-text"}>{children}</dd>
    </div>
  );
}

/** What the build will run. The same values are saved on the project, so this is what the builder gets. */
export function BuildPreview({ values }: { values: BuildPreviewValues }) {
  return (
    <dl className="flex flex-col gap-2">
      <Row label="Framework">
        {values.framework}
        {values.detectedVia && <span className="text-text-subtle"> · found {values.detectedVia}</span>}
      </Row>
      <Row label="Install" mono>
        {values.installCommand || "None"}
      </Row>
      <Row label="Build" mono>
        {values.buildCommand || "None"}
      </Row>
      <Row label="Output" mono>
        {values.outputDirectory || "."}
      </Row>
    </dl>
  );
}

export function previewOf(detected: DetectedBuildConfig): BuildPreviewValues {
  return {
    framework: detected.framework.label,
    detectedVia: detected.matchedOn,
    installCommand: detected.installCommand,
    buildCommand: detected.buildCommand,
    outputDirectory: detected.outputDirectory,
  };
}

export function BuildPreviewSkeleton() {
  return (
    <SkeletonGroup label="Reading build settings" className="flex flex-col gap-2">
      {["w-40", "w-52", "w-32", "w-16"].map((width) => (
        <Skeleton key={width} className={`h-5 ${width}`} />
      ))}
    </SkeletonGroup>
  );
}
