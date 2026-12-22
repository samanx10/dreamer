"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Check, ChevronDown, FileText } from "lucide-react";
import { focusRingInset, popupSurface } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

export function CopyPageButton({ source, slug }: { source: string; slug: string }) {
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [menuOpen]);

  const copyPage = async () => {
    await navigator.clipboard.writeText(source);
    setCopied(true);
    setMenuOpen(false);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div ref={rootRef} className="relative inline-flex">
      <div className="inline-flex h-7 shrink-0 items-stretch overflow-hidden rounded-control border border-border bg-surface">
        <button
          type="button"
          onClick={copyPage}
          className={cn("flex items-center gap-1.5 whitespace-nowrap px-2.5 text-caption font-medium text-text-muted transition-colors duration-instant hover:bg-surface-hover hover:text-text", focusRingInset)}
        >
          {copied ? <Check width={14} height={14} strokeWidth={1.75} aria-hidden className="text-success" /> : <Copy width={14} height={14} strokeWidth={1.75} aria-hidden />}
          {copied ? "Copied" : "Copy page"}
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="More copy options"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className={cn("flex items-center border-l border-border px-1.5 text-text-subtle transition-colors duration-instant hover:bg-surface-hover hover:text-text", focusRingInset)}
        >
          <ChevronDown width={14} height={14} strokeWidth={1.75} aria-hidden />
        </button>
      </div>

      {menuOpen && (
        <div role="menu" className={cn("absolute right-0 top-full z-10 mt-1.5 w-60 overflow-hidden p-1", popupSurface)}>
          <button
            type="button"
            onClick={copyPage}
            role="menuitem" className={cn("flex w-full items-start gap-2.5 rounded-control px-2 py-1.5 text-left text-body text-text transition-colors duration-instant hover:bg-surface-hover", focusRingInset)}
          >
            <Copy width={16} height={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-text-subtle" />
            <span>
              <span className="block">Copy page</span>
              <span className="block text-caption text-text-subtle">Copy this page as Markdown</span>
            </span>
          </button>
          <a
            href={slug ? `/docs/raw/${slug}` : "/docs/raw"}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMenuOpen(false)}
            role="menuitem" className={cn("flex w-full items-start gap-2.5 rounded-control px-2 py-1.5 text-left text-body text-text transition-colors duration-instant hover:bg-surface-hover", focusRingInset)}
          >
            <FileText width={16} height={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-text-subtle" />
            <span>
              <span className="block">View as Markdown</span>
              <span className="block text-caption text-text-subtle">Open the raw .md source</span>
            </span>
          </a>
        </div>
      )}
    </div>
  );
}
