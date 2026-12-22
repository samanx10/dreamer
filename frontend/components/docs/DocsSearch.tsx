"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import type { DocSearchEntry } from "@/lib/docs/docs-search-index";
import { Kbd } from "@/components/ui/Kbd";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

type Result = {
  href: string;
  title: string;
  group: string;
  matchLabel: string;
};

function buildResults(index: DocSearchEntry[], query: string): Result[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: Result[] = [];

  for (const doc of index) {
    const docHref = doc.slug ? `/docs/${doc.slug}` : "/docs";
    const titleMatch = doc.title.toLowerCase().includes(q);
    const excerptMatch = doc.excerpt.toLowerCase().includes(q);

    if (titleMatch || excerptMatch) {
      results.push({ href: docHref, title: doc.title, group: doc.group, matchLabel: doc.title });
    }

    for (const heading of doc.headings) {
      if (heading.label.toLowerCase().includes(q)) {
        results.push({
          href: `${docHref}#${heading.id}`,
          title: doc.title,
          group: doc.group,
          matchLabel: heading.label,
        });
      }
    }
  }

  return results.slice(0, 8);
}

export function DocsSearch({ index }: { index: DocSearchEntry[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const results = useMemo(() => buildResults(index, query), [index, query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || e.key === "/") {
        const target = e.target as HTMLElement;
        if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
        e.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => inputRef.current?.focus());
      }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      go(results[activeIndex].href);
    }
  };

  return (
    <div ref={rootRef} className="relative w-full">
      <div className="relative">
        <Search width={14} height={14} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-subtle" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onInputKeyDown}
          placeholder="Search docs…"
          aria-label="Search docs"
          role="combobox"
          aria-expanded={open && !!query}
          aria-controls="docs-search-results"
          aria-autocomplete="list"
          className="h-8 w-full rounded-control border border-border bg-surface pl-8 pr-12 text-body text-text outline-hidden transition-colors duration-instant placeholder:text-text-subtle hover:border-border-strong focus-visible:border-accent"
        />
        {query ? (
          <button
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className={cn("absolute right-2 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-chip text-text-subtle hover:text-text", focusRing)}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <span className="pointer-events-none absolute right-1.5 top-1/2 hidden -translate-y-1/2 gap-0.5 sm:flex" aria-hidden>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
        )}
      </div>

      {open && query && (
        <div id="docs-search-results" className="absolute left-0 right-0 z-50 mt-1.5 max-h-80 overflow-hidden overflow-y-auto rounded-card border border-border bg-surface-raised shadow-popover">
          {results.length === 0 ? (
            <p className="px-4 py-6 text-center text-body text-text-subtle">No results for &ldquo;{query}&rdquo;</p>
          ) : (
            <ul className="p-1" role="listbox" aria-label="Search results">
              {results.map((r, i) => (
                <li key={r.href} role="option" aria-selected={i === activeIndex}>
                  <button
                    type="button"
                    onClick={() => go(r.href)}
                    onMouseEnter={() => setActiveIndex(i)}
                    className={cn(
                      "flex w-full flex-col rounded-control px-2.5 py-1.5 text-left outline-hidden",
                      i === activeIndex && "bg-surface-hover",
                    )}
                  >
                    <span className="text-body text-text">{r.matchLabel}</span>
                    <span className="text-caption text-text-subtle">
                      {r.group} {r.matchLabel !== r.title ? `\u2022 ${r.title}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
