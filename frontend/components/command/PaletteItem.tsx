"use client";

import { Command } from "cmdk";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Shortcut } from "@/components/ui/Kbd";
import { cn } from "@/lib/utils";

export interface PaletteItemProps {
  /** Unique id for cmdk (not searched). */
  value: string;
  /** Searchable words: label first, then slug, URL, synonyms. */
  keywords: string[];
  icon?: LucideIcon;
  /** Replaces the icon, e.g. a StatusLight. */
  leading?: ReactNode;
  label: ReactNode;
  /** Secondary text: slug, URL or a reason the item is unavailable. */
  detail?: ReactNode;
  shortcut?: string[];
  shortcutSequence?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export function PaletteItem({
  value,
  keywords,
  icon: Icon,
  leading,
  label,
  detail,
  shortcut,
  shortcutSequence,
  disabled,
  onSelect,
}: PaletteItemProps) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "flex h-9 cursor-default select-none items-center gap-2.5 rounded-control px-2 text-body text-text",
        "data-[selected=true]:bg-accent-subtle data-[disabled=true]:text-text-subtle",
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-text-subtle">
        {leading ?? (Icon && <Icon width={16} height={16} strokeWidth={1.75} aria-hidden />)}
      </span>
      <span className="min-w-0 truncate">{label}</span>
      {detail && <span className="min-w-0 flex-1 truncate text-caption text-text-subtle">{detail}</span>}
      {!detail && <span className="flex-1" />}
      {shortcut && <Shortcut keys={shortcut} sequence={shortcutSequence} className="shrink-0" />}
    </Command.Item>
  );
}

export function PaletteGroup({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Command.Group heading={heading} className="pb-1">
      {children}
    </Command.Group>
  );
}
