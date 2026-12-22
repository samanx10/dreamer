import { cn } from "@/lib/utils";
import { GallerySection } from "./GallerySection";

const SURFACES = [
  { name: "bg", className: "bg-bg" },
  { name: "surface", className: "bg-surface" },
  { name: "surface-raised", className: "bg-surface-raised" },
  { name: "surface-hover", className: "bg-surface-hover" },
  { name: "primary", className: "bg-primary" },
  { name: "accent", className: "bg-accent" },
  { name: "accent-subtle", className: "bg-accent-subtle" },
  { name: "success", className: "bg-success" },
  { name: "warning", className: "bg-warning" },
  { name: "danger", className: "bg-danger" },
];

const BORDERS = [
  { name: "border", className: "border-border" },
  { name: "border-strong", className: "border-border-strong" },
  { name: "border-input", className: "border-border-input" },
];

const TEXT = [
  { name: "text", className: "text-text" },
  { name: "text-muted", className: "text-text-muted" },
  { name: "text-subtle", className: "text-text-subtle" },
];

const TYPE_SCALE = [
  { name: "text-display", className: "text-display", sample: "1,284 requests" },
  { name: "text-title", className: "text-title", sample: "Project settings" },
  { name: "text-title-sm", className: "text-title-sm", sample: "Build and output" },
  { name: "text-lead", className: "text-lead", sample: "No deployments yet. Push to main or press Deploy." },
  { name: "text-body-strong", className: "text-body-strong", sample: "storefront" },
  { name: "text-body", className: "text-body", sample: "Built in 1m 42s from main" },
  { name: "text-caption", className: "text-caption", sample: "3m ago · a1b2c3d" },
  { name: "text-micro", className: "text-micro", sample: "ESC" },
];

const RADII = [
  { name: "rounded-chip 4", className: "rounded-chip" },
  { name: "rounded-control 6", className: "rounded-control" },
  { name: "rounded-card 8", className: "rounded-card" },
  { name: "rounded-dialog 12", className: "rounded-dialog" },
];

export function TokensSection() {
  return (
    <GallerySection id="tokens" title="Tokens" description="Colour means state. Everything else is the night-tinted neutral ramp.">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
        {SURFACES.map((s) => (
          <div key={s.name} className="flex flex-col gap-1.5">
            <div className={cn("h-12 rounded-control border border-border", s.className)} />
            <span className="truncate font-mono text-micro text-text-subtle">{s.name}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-6">
        {BORDERS.map((b) => (
          <div key={b.name} className={cn("flex h-10 w-40 items-center justify-center rounded-control border bg-surface font-mono text-caption text-text-muted", b.className)}>
            {b.name}
          </div>
        ))}
        {TEXT.map((t) => (
          <span key={t.name} className={cn("flex h-10 items-center font-mono text-body", t.className)}>
            {t.name}
          </span>
        ))}
      </div>
      <div className="flex flex-col divide-y divide-border">
        {TYPE_SCALE.map((t) => (
          <div key={t.name} className="flex items-baseline gap-4 py-2">
            <span className="w-32 shrink-0 font-mono text-caption text-text-subtle">{t.name}</span>
            <span className={cn("min-w-0 truncate text-text", t.className)}>{t.sample}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-4">
        {RADII.map((r) => (
          <div key={r.name} className={cn("flex size-24 items-end border border-border-strong bg-surface p-2 font-mono text-micro text-text-subtle", r.className)}>
            {r.name}
          </div>
        ))}
        {["shadow-card", "shadow-popover", "shadow-dialog"].map((shadow) => (
          <div key={shadow} className={cn("flex size-24 items-end rounded-card border border-border bg-surface-raised p-2 font-mono text-micro text-text-subtle", shadow)}>
            {shadow}
          </div>
        ))}
      </div>
    </GallerySection>
  );
}
