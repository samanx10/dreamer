"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { fieldBase, focusRing, listItem, popupMotion, popupSurface } from "./styles";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Secondary text on the right of the option. */
  hint?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string> {
  value: T | null;
  onValueChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  size?: "sm" | "md";
  /** Use with a visible <label htmlFor={id}> or pass aria-label. */
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  name?: string;
  className?: string;
}

/** Single-value select on Base UI. Opens below the trigger; full keyboard and typeahead support. */
export function Select<T extends string>({
  value,
  onValueChange,
  options,
  placeholder = "Select…",
  disabled,
  invalid,
  size = "md",
  id,
  name,
  className,
  ...aria
}: SelectProps<T>) {
  const items = options.map((option) => ({ value: option.value, label: option.label }));

  return (
    <BaseSelect.Root
      items={items}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next as T);
      }}
      disabled={disabled}
      name={name}
    >
      <BaseSelect.Trigger
        id={id}
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"]}
        aria-invalid={invalid || undefined}
        className={cn(
          fieldBase,
          focusRing,
          "focus-visible:outline-offset-1 inline-flex cursor-default items-center justify-between gap-2 text-left data-popup-open:border-accent",
          size === "sm" ? "h-7 px-2" : "h-8 px-2.5",
          className,
        )}
      >
        <BaseSelect.Value placeholder={placeholder} className="truncate data-placeholder:text-text-subtle" />
        <BaseSelect.Icon className="shrink-0 text-text-subtle">
          <ChevronsUpDown width={14} height={14} strokeWidth={1.75} aria-hidden />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-popover">
          <BaseSelect.Popup
            className={cn(
              popupSurface,
              popupMotion,
              "max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto p-1",
            )}
          >
            <BaseSelect.List>
              {options.map((option) => (
                <BaseSelect.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  className={cn(listItem, "pr-8 relative")}
                >
                  <BaseSelect.ItemText className="truncate">{option.label}</BaseSelect.ItemText>
                  {option.hint && <span className="ml-auto text-caption text-text-subtle">{option.hint}</span>}
                  <BaseSelect.ItemIndicator className="absolute right-2 text-accent">
                    <Check width={14} height={14} strokeWidth={2} aria-hidden />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
