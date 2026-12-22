"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { Menu, MenuRadioGroup, MenuRadioItem } from "@/components/ui/Menu";
import { IconButton } from "@/components/ui/IconButton";
import { focusRing } from "@/components/ui/styles";
import { setThemePreference, THEME_OPTIONS, useThemePreference, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const ICONS: Record<ThemePreference, LucideIcon> = { dark: Moon, light: Sun, system: Monitor };

/**
 * Dark / Light / System. "segmented" is a radio group for the expanded
 * sidebar; "menu" is a single icon button for the collapsed one.
 */
export function ThemeControl({ variant = "segmented", className }: { variant?: "segmented" | "menu"; className?: string }) {
  const preference = useThemePreference();

  if (variant === "menu") {
    return (
      <Menu
        side="right"
        align="end"
        trigger={<IconButton icon={ICONS[preference]} label="Theme" tooltipSide="right" className={className} />}
      >
        <MenuRadioGroup value={preference} onValueChange={setThemePreference}>
          {THEME_OPTIONS.map((option) => (
            <MenuRadioItem key={option.value} value={option.value} icon={ICONS[option.value]}>
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </Menu>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cn("inline-flex h-7 items-center gap-0.5 rounded-control border border-border bg-bg p-0.5", className)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const index = THEME_OPTIONS.findIndex((o) => o.value === preference);
        const step = event.key === "ArrowRight" ? 1 : -1;
        const next = THEME_OPTIONS[(index + step + THEME_OPTIONS.length) % THEME_OPTIONS.length];
        setThemePreference(next.value);
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]");
        buttons[THEME_OPTIONS.indexOf(next)]?.focus();
      }}
    >
      {THEME_OPTIONS.map((option) => {
        const Icon = ICONS[option.value];
        const checked = option.value === preference;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.label}
            title={option.label}
            tabIndex={checked ? 0 : -1}
            onClick={() => setThemePreference(option.value)}
            className={cn(
              "inline-flex h-full flex-1 items-center justify-center rounded-chip px-2 text-text-subtle transition-colors duration-instant hover:text-text",
              "aria-checked:bg-surface-hover aria-checked:text-text",
              focusRing,
            )}
          >
            <Icon width={14} height={14} strokeWidth={1.75} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
