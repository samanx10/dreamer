"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { CardLink } from "@/components/ui/Card";
import { listTemplates } from "@/lib/dashboard-api";
import type { Template } from "@/lib/dashboard-types";

/** Templates this server offers. Empty while loading, when none are published, and on error: they are an extra. */
export function useTemplates(): Template[] {
  const [templates, setTemplates] = useState<Template[]>([]);
  useEffect(() => {
    listTemplates()
      .then(setTemplates)
      .catch(() => undefined);
  }, []);
  return templates;
}

export function templatePath(id: string): string {
  return `/dashboard/new?template=${encodeURIComponent(id)}`;
}

/** Start from a template instead of a repository. Renders nothing when there are none to offer. */
export function TemplateGallery() {
  const templates = useTemplates();
  if (templates.length === 0) return null;

  return (
    <section aria-labelledby="templates-title" className="flex flex-col gap-3 border-t border-border pt-6">
      <div className="flex flex-col gap-1">
        <h2 id="templates-title" className="text-body-strong text-text">
          Start from a template
        </h2>
        <p className="text-body text-text-muted">Dreamer creates the repository in your GitHub account and deploys it.</p>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {templates.map((template) => (
          <li key={template.id}>
            <CardLink href={templatePath(template.id)} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="flex min-w-0 flex-col">
                <span className="text-body-strong text-text">{template.name}</span>
                <span className="truncate text-caption text-text-subtle">{template.description}</span>
              </span>
              <ArrowRight width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
            </CardLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
