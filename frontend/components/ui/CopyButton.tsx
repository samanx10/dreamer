"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Tooltip } from "./Tooltip";
import { focusRing } from "./styles";

async function writeClipboard(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Older browsers or insecure contexts: fall back to a hidden textarea.
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/** Copy, then a short confirmation shared by CopyButton and the palette. */
export function useCopy(resetMs = 1500) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy(value: string) {
    const ok = await writeClipboard(value);
    if (!ok) return false;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), resetMs);
    return true;
  }

  return { copied, copy };
}

export interface CopyButtonProps {
  value: string;
  /** What is copied, for the accessible name ("Copy URL"). */
  label?: string;
  /** "icon" is a square button; "inline" shows the word Copy / Copied. */
  variant?: "icon" | "inline";
  /** The word(s) on an "inline" button, when "Copy" alone doesn't say what. */
  text?: string;
  size?: "sm" | "md";
  className?: string;
}

/** Inline "Copied" feedback for 1.5s, announced politely. Copy actions never toast. */
export function CopyButton({ value, label = "Copy", variant = "icon", text = "Copy", size = "sm", className }: CopyButtonProps) {
  const { copied, copy } = useCopy();
  const Icon = copied ? Check : Copy;

  const button = (
    <button
      type="button"
      aria-label={variant === "icon" ? label : undefined}
      onClick={() => void copy(value)}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1 rounded-control text-text-subtle transition-colors duration-instant hover:bg-surface-hover hover:text-text",
        variant === "icon" ? (size === "sm" ? "size-6" : "size-8") : "h-6 px-1.5 text-caption font-medium",
        copied && "text-success hover:text-success",
        focusRing,
        className,
      )}
    >
      <Icon width={14} height={14} strokeWidth={1.75} aria-hidden />
      {variant === "inline" && <span>{copied ? "Copied" : text}</span>}
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );

  return variant === "icon" ? <Tooltip content={copied ? "Copied" : label}>{button}</Tooltip> : button;
}
