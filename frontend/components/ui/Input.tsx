"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { fieldBase, focusRing } from "./styles";

export interface InputProps extends Omit<ComponentProps<"input">, "size"> {
  invalid?: boolean;
  /** Mono for keys, commands, paths. */
  mono?: boolean;
  size?: "sm" | "md";
}

export function Input({ invalid, mono, size = "md", className, ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={cn(
        fieldBase,
        focusRing,
        "focus-visible:outline-offset-1",
        size === "sm" ? "h-7 px-2" : "h-8 px-2.5",
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}

export interface TextareaProps extends ComponentProps<"textarea"> {
  invalid?: boolean;
  mono?: boolean;
}

export function Textarea({ invalid, mono, className, rows = 3, ...props }: TextareaProps) {
  return (
    <textarea
      rows={rows}
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={cn(fieldBase, focusRing, "focus-visible:outline-offset-1 min-h-16 resize-y px-2.5 py-1.5", mono && "font-mono", className)}
      {...props}
    />
  );
}

export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  invalid?: boolean;
}

export interface FieldProps {
  label: ReactNode;
  /** Shown under the control; replaced by `error` when present. */
  helper?: ReactNode;
  error?: ReactNode;
  /** Optional marker next to the label ("Optional"). */
  hint?: ReactNode;
  id?: string;
  className?: string;
  children: (control: FieldControlProps) => ReactNode;
}

/**
 * Label above, helper or error below, wired with aria-describedby and
 * aria-invalid. Render prop so any control (Input, Textarea, Select) fits.
 */
export function Field({ label, helper, error, hint, id, className, children }: FieldProps) {
  const autoId = useId();
  const controlId = id ?? `field-${autoId}`;
  const messageId = `${controlId}-message`;
  const message = error ?? helper;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={controlId} className="flex items-baseline justify-between gap-2 text-body-strong text-text">
        <span>{label}</span>
        {hint && <span className="text-caption text-text-subtle">{hint}</span>}
      </label>
      {children({
        id: controlId,
        "aria-describedby": message ? messageId : undefined,
        "aria-invalid": error ? true : undefined,
        invalid: Boolean(error),
      })}
      {message && (
        <p id={messageId} className={cn("text-caption", error ? "text-danger" : "text-text-subtle")}>
          {message}
        </p>
      )}
    </div>
  );
}

export type TextFieldProps = Omit<FieldProps, "children" | "id"> & InputProps;

/** Field + Input in one, for the common case. */
export function TextField({ label, helper, error, hint, className, id, ...inputProps }: TextFieldProps) {
  return (
    <Field label={label} helper={helper} error={error} hint={hint} id={id} className={className}>
      {(control) => <Input {...inputProps} {...control} />}
    </Field>
  );
}

export type TextareaFieldProps = Omit<FieldProps, "children" | "id"> & TextareaProps;

export function TextareaField({ label, helper, error, hint, className, id, ...textareaProps }: TextareaFieldProps) {
  return (
    <Field label={label} helper={helper} error={error} hint={hint} id={id} className={className}>
      {(control) => <Textarea {...textareaProps} {...control} />}
    </Field>
  );
}
