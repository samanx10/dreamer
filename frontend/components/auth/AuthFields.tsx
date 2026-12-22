"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Field, Input, type InputProps } from "@/components/ui/Input";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

/** Auth forms use a taller field (36px) than the dense dashboard (32px). */
export const AUTH_INPUT = "h-9 text-lead";

export interface AuthTextFieldProps extends Omit<InputProps, "id"> {
  label: ReactNode;
  error?: ReactNode;
  helper?: ReactNode;
  /** Right side of the label row, e.g. a short hint or link. */
  hint?: ReactNode;
}

export function AuthTextField({ label, error, helper, hint, className, ...props }: AuthTextFieldProps) {
  return (
    <Field label={label} error={error} helper={helper} hint={hint}>
      {(control) => <Input {...props} {...control} className={cn(AUTH_INPUT, className)} />}
    </Field>
  );
}

/** A password field with a show/hide toggle inside the input. */
export function PasswordField({ label, error, helper, hint, className, ...props }: AuthTextFieldProps) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Field label={label} error={error} helper={helper} hint={hint}>
      {(control) => (
        <div className="relative">
          <Input
            {...props}
            {...control}
            type={visible ? "text" : "password"}
            spellCheck={false}
            className={cn(AUTH_INPUT, "pr-9", className)}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            className={cn(
              "absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-chip text-text-subtle transition-colors duration-instant hover:text-text",
              focusRing,
            )}
          >
            <Icon width={15} height={15} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      )}
    </Field>
  );
}

/**
 * 0 = under 8 characters (the API's only rule), then 1–4 from length 12+,
 * mixed case, a digit and a symbol. A nudge only: nothing here is enforced.
 */
export function passwordScore(value: string): 0 | 1 | 2 | 3 | 4 {
  if (value.length < 8) return 0;
  const checks = [value.length >= 12, /[a-z]/.test(value) && /[A-Z]/.test(value), /\d/.test(value), /[^A-Za-z0-9]/.test(value)];
  const passed = checks.filter(Boolean).length;
  return Math.max(1, passed) as 1 | 2 | 3 | 4;
}

const STRENGTH = [
  { label: "Too short", bar: "bg-danger" },
  { label: "Weak", bar: "bg-danger" },
  { label: "Fair", bar: "bg-warning" },
  { label: "Good", bar: "bg-success" },
  { label: "Strong", bar: "bg-success" },
] as const;

/** Four segments under a new-password field, with a text label so it never relies on colour alone. */
export function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;
  const score = passwordScore(value);
  const { label, bar } = STRENGTH[score];
  return (
    <div className="-mt-2 flex items-center gap-3" aria-live="polite">
      <div className="flex flex-1 gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn("h-1 flex-1 rounded-full transition-colors duration-fast", i <= Math.max(score, 1) ? bar : "bg-border")}
          />
        ))}
      </div>
      <span className="w-16 text-right text-caption text-text-subtle">{label}</span>
    </div>
  );
}

/** "or" between the GitHub button and the email form. */
export function AuthDivider({ children = "or" }: { children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-caption text-text-subtle">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
