import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function GallerySection({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-16 flex-col gap-4 border-t border-border pt-8">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-title-sm text-text">
          {title}
        </h2>
        {description && <p className="max-w-2xl text-body text-text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** A labelled specimen: one state of one primitive. */
export function Specimen({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <span className="text-caption text-text-subtle">{label}</span>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

export function SpecimenGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid gap-6 sm:grid-cols-2 lg:grid-cols-3", className)}>{children}</div>;
}
