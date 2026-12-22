"use client";

import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Visible label; omit only when an aria-label is given. */
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  "aria-label"?: string;
  name?: string;
  className?: string;
}

export function Switch({ checked, onCheckedChange, label, description, disabled, name, className, ...aria }: SwitchProps) {
  const id = useId();
  const descriptionId = description ? `${id}-description` : undefined;

  const control = (
    <BaseSwitch.Root
      checked={checked}
      onCheckedChange={(next) => onCheckedChange(next)}
      disabled={disabled}
      name={name}
      aria-label={aria["aria-label"]}
      aria-describedby={descriptionId}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-border-input bg-surface-hover p-px",
        "transition-[background-color,border-color] duration-fast ease-enter",
        "data-checked:border-accent data-checked:bg-accent",
        "data-disabled:cursor-not-allowed data-disabled:opacity-50",
        focusRing,
      )}
    >
      <BaseSwitch.Thumb
        className={cn(
          "block size-4 rounded-full bg-text-muted transition-[translate,background-color] duration-fast ease-enter motion-reduce:transition-none",
          "data-checked:translate-x-4 data-checked:bg-on-accent",
        )}
      />
    </BaseSwitch.Root>
  );

  if (!label) return <span className={className}>{control}</span>;

  return (
    <label className={cn("flex cursor-pointer items-start justify-between gap-4", disabled && "cursor-not-allowed", className)}>
      <span className="flex flex-col gap-0.5">
        <span className="text-body-strong text-text">{label}</span>
        {description && (
          <span id={descriptionId} className="text-caption text-text-subtle">
            {description}
          </span>
        )}
      </span>
      {control}
    </label>
  );
}
