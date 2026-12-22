"use client";

import { useEffect, useState } from "react";
import type { DocHeading } from "@/lib/docs/docs-headings";
import { focusRingInset } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

export function OnThisPage({ headings }: { headings: DocHeading[] }) {
  const [activeId, setActiveId] = useState<string | undefined>(headings[0]?.id);

  useEffect(() => {
    if (headings.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: "-72px 0px -70% 0px", threshold: 0 }
    );

    headings.forEach((h) => {
      const el = document.getElementById(h.id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [headings]);

  if (headings.length === 0) return null;

  return (
    <nav aria-labelledby="on-this-page-title">
      <p id="on-this-page-title" className="mb-2 text-micro uppercase tracking-wider text-text-subtle">
        On this page
      </p>
      <ul className="flex flex-col border-l border-border">
        {headings.map((h) => {
          const isActive = h.id === activeId;
          return (
            <li key={h.id}>
              <a
                href={`#${h.id}`}
                aria-current={isActive ? "location" : undefined}
                className={cn(
                  "-ml-px block border-l py-1 pr-2 text-caption leading-[18px] transition-colors duration-instant",
                  h.depth === 3 ? "pl-6" : "pl-3",
                  isActive ? "border-accent text-text" : "border-transparent text-text-subtle hover:text-text-muted",
                  focusRingInset,
                )}
              >
                {h.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
