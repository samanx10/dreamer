"use client";

import { useId, useState, type ClipboardEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextareaField, TextField } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import type { EnvironmentTarget, EnvVariable } from "@/lib/dashboard-types";
import { ENVIRONMENT_LABEL } from "./EnvVariableRow";

const ALL_ENVIRONMENTS: EnvironmentTarget[] = ["PRODUCTION", "PREVIEW", "DEVELOPMENT"];

// Mirrors the API's env-variables.types.ts (ENV_KEY_REGEX and
// RESERVED_ENV_KEY_PREFIXES) so the form can say what's wrong before the
// request. The API stays the authority.
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_PREFIXES = [
  "AWS_",
  "GIT_",
  "REDIS_",
  "DEPLOYMENT_",
  "PROJECT_",
  "ROOT_DIRECTORY",
  "INSTALL_COMMAND",
  "BUILD_COMMAND",
  "OUTPUT_DIRECTORY",
  "COMMIT_HASH",
  "BRANCH",
];

export interface EnvVariableFormValues {
  key: string;
  value: string;
  environments: EnvironmentTarget[];
  isSecret: boolean;
  description: string;
}

function keyError(key: string, existingKeys: string[]): string | undefined {
  if (!key) return "Enter a key.";
  if (!KEY_PATTERN.test(key)) return "Use letters, numbers and underscores, and don't start with a number.";
  const upper = key.toUpperCase();
  const reserved = RESERVED_PREFIXES.find((prefix) => upper.startsWith(prefix));
  if (reserved) return `Names starting with ${reserved} are reserved by the platform.`;
  if (existingKeys.includes(key)) return `${key} already exists. Edit it instead.`;
  return undefined;
}

/**
 * Add or edit one variable in a Dialog. API failures are reported by the
 * mutation toast and the dialog stays open with the values kept. Remount
 * (change `key`) for each open so the fields start fresh.
 */
export function EnvVariableDialog({
  open,
  onOpenChange,
  initial,
  existingKeys,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: EnvVariable;
  /** Keys already in the project, for the duplicate check when adding. */
  existingKeys: string[];
  onSubmit: (values: EnvVariableFormValues) => Promise<void>;
}) {
  const formId = useId();
  const isEditing = Boolean(initial);

  const [key, setKey] = useState(initial?.key ?? "");
  const [value, setValue] = useState(initial?.value ?? "");
  const [environments, setEnvironments] = useState<EnvironmentTarget[]>(initial?.environments ?? ALL_ENVIRONMENTS);
  const [isSecret, setIsSecret] = useState(initial?.isSecret ?? true);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [keyTouched, setKeyTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const keyProblem = isEditing ? undefined : keyError(key.trim(), existingKeys);
  const valueProblem = !isEditing && value === "" ? "Enter a value." : undefined;
  const environmentsProblem = environments.length === 0 ? "Choose at least one environment." : undefined;
  // Keeping the stored secret when the field is left empty.
  const keepsSecret = isEditing && Boolean(initial?.isSecret);

  function setEnvironment(env: EnvironmentTarget, on: boolean) {
    setEnvironments((prev) => (on ? ALL_ENVIRONMENTS.filter((e) => e === env || prev.includes(e)) : prev.filter((e) => e !== env)));
  }

  /** Pasting "KEY=value" into the key field fills both fields. */
  function handleKeyPaste(event: ClipboardEvent<HTMLInputElement>) {
    if (isEditing) return;
    const text = event.clipboardData.getData("text").trim();
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(text);
    if (!match || text.includes("\n")) return;
    event.preventDefault();
    let pasted = match[2];
    if ((pasted.startsWith('"') && pasted.endsWith('"')) || (pasted.startsWith("'") && pasted.endsWith("'"))) {
      pasted = pasted.slice(1, -1);
    }
    setKey(match[1]);
    setValue(pasted);
    setKeyTouched(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (keyProblem || valueProblem || environmentsProblem) return;
    setSubmitting(true);
    try {
      await onSubmit({ key: key.trim(), value, environments, isSecret, description: description.trim() });
    } catch {
      // Reported by the mutation toast; the dialog keeps the values.
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      size="lg"
      title={isEditing ? `Edit ${initial?.key}` : "Add environment variable"}
      description={
        isEditing
          ? "Changes apply to the next deployment."
          : "Encrypted at rest and passed to your builds. Tip: paste KEY=value into the key field."
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={submitting}>
            {isEditing ? "Save variable" : "Add variable"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          label="Key"
          mono
          autoFocus={!isEditing}
          autoComplete="off"
          spellCheck={false}
          name="env-variable-key"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          placeholder="DATABASE_URL"
          value={key}
          disabled={isEditing}
          onChange={(event) => setKey(event.target.value)}
          onBlur={() => setKeyTouched(true)}
          onPaste={handleKeyPaste}
          helper={isEditing ? "Keys can't be renamed. Delete the variable and add a new one instead." : undefined}
          error={(keyTouched || attempted) && keyProblem ? keyProblem : undefined}
        />

        <TextareaField
          label="Value"
          mono
          rows={3}
          autoComplete="off"
          spellCheck={false}
          name="env-variable-value"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          autoFocus={isEditing}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={keepsSecret ? "Leave empty to keep the current value" : undefined}
          helper={keepsSecret ? "The current value stays unless you type a new one." : undefined}
          error={attempted ? valueProblem : undefined}
        />

        <fieldset className="flex flex-col gap-3" aria-describedby={`${formId}-env-help`}>
          <legend className="text-body-strong text-text">Environments</legend>
          <p id={`${formId}-env-help`} className="-mt-2 text-caption text-text-subtle">
            Production is the production branch; Preview is every other branch.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
            {ALL_ENVIRONMENTS.map((env) => (
              <Switch
                key={env}
                label={ENVIRONMENT_LABEL[env]}
                checked={environments.includes(env)}
                onCheckedChange={(on) => setEnvironment(env, on)}
                className="flex-row-reverse justify-end"
              />
            ))}
          </div>
          {attempted && environmentsProblem && <p className="text-caption text-danger">{environmentsProblem}</p>}
        </fieldset>

        <Switch
          label="Secret"
          description="Masked in the dashboard. Revealing it is rate limited."
          checked={isSecret}
          onCheckedChange={setIsSecret}
          className="flex-row-reverse justify-end"
        />

        <TextField
          label="Description"
          hint="Optional"
          maxLength={500}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What this is for"
        />
      </form>
    </Dialog>
  );
}
