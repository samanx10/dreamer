"use client";

import { useId } from "react";
import { Field, TextField } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { MAX_TOKEN_NAME_LENGTH, SCOPES, type ApiScope, type TokenGrant } from "@/lib/api-tokens";

const EXPIRY_OPTIONS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
  { value: "never", label: "Never" },
];

/** Enough for dreamer deploy and dreamer logs. Reading secrets is always a deliberate choice. */
export const DEPLOY_SCOPES: ApiScope[] = ["projects:read", "deployments:read", "deployments:write"];

export function grantProblems(grant: TokenGrant): { name?: string; scopes?: string } {
  return {
    name: grant.name.trim() ? undefined : "Enter a name.",
    scopes: grant.scopes.length ? undefined : "Turn on at least one permission.",
  };
}

/** Name, permissions and expiry of a token: shared by the create dialog and the CLI approval page. */
export function TokenGrantFields({
  grant,
  onChange,
  showProblems,
  nameHelper,
  autoFocus,
}: {
  grant: TokenGrant;
  onChange: (grant: TokenGrant) => void;
  showProblems: boolean;
  nameHelper: string;
  autoFocus?: boolean;
}) {
  const scopesLabelId = useId();
  const problems = showProblems ? grantProblems(grant) : {};

  function toggle(scope: ApiScope, on: boolean) {
    const next = new Set(grant.scopes);
    if (on) next.add(scope);
    else next.delete(scope);
    // Reading a value means finding the variable first, so these two go together.
    if (scope === "env:reveal" && on) next.add("env:read");
    if (scope === "env:read" && !on) next.delete("env:reveal");
    onChange({ ...grant, scopes: SCOPES.map(({ id }) => id).filter((id) => next.has(id)) });
  }

  return (
    <div className="flex flex-col gap-5">
      <TextField
        label="Name"
        value={grant.name}
        onChange={(event) => onChange({ ...grant, name: event.target.value })}
        helper={nameHelper}
        error={problems.name}
        maxLength={MAX_TOKEN_NAME_LENGTH}
        autoComplete="off"
        autoFocus={autoFocus}
      />
      <div role="group" aria-labelledby={scopesLabelId} className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <span id={scopesLabelId} className="text-body-strong text-text">
            Permissions
          </span>
          {problems.scopes && (
            <span role="alert" className="text-caption text-danger">
              {problems.scopes}
            </span>
          )}
        </div>
        {SCOPES.map((scope) => (
          <Switch
            key={scope.id}
            checked={grant.scopes.includes(scope.id)}
            onCheckedChange={(on) => toggle(scope.id, on)}
            label={scope.label}
            description={scope.description}
          />
        ))}
      </div>
      <Field
        label="Expires"
        helper={grant.expiresInDays === null ? "It works until you revoke it. A date is safer." : "After this it stops working and you create a new one."}
      >
        {(control) => (
          <Select
            id={control.id}
            aria-describedby={control["aria-describedby"]}
            value={grant.expiresInDays === null ? "never" : String(grant.expiresInDays)}
            onValueChange={(value) => onChange({ ...grant, expiresInDays: value === "never" ? null : Number(value) })}
            options={EXPIRY_OPTIONS}
            className="w-full sm:w-40"
          />
        )}
      </Field>
    </div>
  );
}
