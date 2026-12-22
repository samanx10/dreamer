"use client";

import { useId, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff, Plus, Rocket, Trash2, Upload } from "lucide-react";
import type { EnvironmentTarget } from "@/lib/dashboard-types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import { NewProjectShell, ProjectSummaryCard, type ProjectSummary } from "./NewProjectShell";

const ALL_ENVIRONMENTS: EnvironmentTarget[] = ["PRODUCTION", "PREVIEW", "DEVELOPMENT"];

export interface StagedEnvVar {
  key: string;
  value: string;
  environments: EnvironmentTarget[];
}

/**
 * Parses pasted .env file contents into staged rows — `KEY=value` per
 * line, skipping blank lines and full-line comments. Doesn't attempt to
 * handle every shell-quoting edge case a real `.env` parser (like dotenv's)
 * would, since this only feeds a form the user can still review and edit
 * before submitting — a slightly-wrong parse is correctable here in a way
 * it wouldn't be if this fed straight into storage.
 */
function parseEnvFileContents(raw: string): StagedEnvVar[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const eqIndex = line.indexOf("=");
      if (eqIndex === -1) return null;
      const key = line.slice(0, eqIndex).trim();
      let value = line.slice(eqIndex + 1).trim();
      // Strip a single matching pair of surrounding quotes — common in
      // .env files (KEY="value with spaces") but not part of the actual value.
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      return key ? { key, value, environments: [...ALL_ENVIRONMENTS] } : null;
    })
    .filter((row): row is StagedEnvVar => row !== null);
}

/**
 * Attributes that keep browsers and password managers away from env fields.
 * Without them Chrome reads a text input followed by a password input as a
 * login form and fills the saved email and password in (audit W1).
 */
export const NO_AUTOFILL = {
  autoComplete: "off",
  spellCheck: false,
  autoCapitalize: "off",
  autoCorrect: "off",
  "data-1p-ignore": true,
  "data-lpignore": "true",
  "data-bwignore": true,
  "data-form-type": "other",
} as const;

/**
 * Masking the value with -webkit-text-security keeps it a plain text input,
 * so no credential heuristic ever sees a password field. Browsers without
 * that property fall back to type="password" with autocomplete="new-password",
 * which saved logins are never filled into.
 */
const CAN_MASK_TEXT = typeof CSS !== "undefined" && CSS.supports("-webkit-text-security", "disc");

const ROW_GRID = "grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2";

function EnvVarRow({
  row,
  index,
  idPrefix,
  onChange,
  onRemove,
}: {
  row: StagedEnvVar;
  index: number;
  idPrefix: string;
  onChange: (next: StagedEnvVar) => void;
  onRemove: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const masked = !revealed;

  return (
    <div role="group" aria-label={`Variable ${index + 1}`} className={cn(ROW_GRID, "px-4 py-2")}>
      <Input
        {...NO_AUTOFILL}
        id={`${idPrefix}-key-${index}`}
        name={`${idPrefix}-env-key-${index}`}
        aria-label={`Key ${index + 1}`}
        mono
        value={row.key}
        onChange={(e) => onChange({ ...row, key: e.target.value })}
        placeholder="KEY"
      />
      <div className="relative">
        <Input
          {...NO_AUTOFILL}
          id={`${idPrefix}-value-${index}`}
          name={`${idPrefix}-env-value-${index}`}
          aria-label={`Value ${index + 1}`}
          mono
          type={CAN_MASK_TEXT || revealed ? "text" : "password"}
          autoComplete={CAN_MASK_TEXT ? "off" : "new-password"}
          value={row.value}
          onChange={(e) => onChange({ ...row, value: e.target.value })}
          placeholder="value"
          className={cn("pr-9", CAN_MASK_TEXT && masked && row.value && "[-webkit-text-security:disc]")}
        />
        <IconButton
          icon={revealed ? EyeOff : Eye}
          label={revealed ? "Hide value" : "Show value"}
          size="sm"
          onClick={() => setRevealed((v) => !v)}
          className="absolute right-1 top-1/2 -translate-y-1/2"
        />
      </div>
      <IconButton icon={Trash2} label={`Remove variable ${index + 1}`} onClick={onRemove} />
    </div>
  );
}

export function NewProjectEnvVarsForm({
  onDeploy,
  onBack,
  deploying,
  summary,
}: {
  onDeploy: (envVars: StagedEnvVar[]) => void;
  onBack: () => void;
  deploying: boolean;
  summary: ProjectSummary;
}) {
  const idPrefix = useId().replace(/:/g, "");
  const fileInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<StagedEnvVar[]>([{ key: "", value: "", environments: [...ALL_ENVIRONMENTS] }]);
  function updateRow(index: number, next: StagedEnvVar) {
    setRows((prev) => prev.map((row, i) => (i === index ? next : row)));
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  function addRow() {
    setRows((prev) => [...prev, { key: "", value: "", environments: [...ALL_ENVIRONMENTS] }]);
  }

  function handleImportEnvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    file.text().then((text) => {
      const parsed = parseEnvFileContents(text);
      if (parsed.length === 0) return;
      // Replaces any still-empty starter row rather than appending after
      // it — a fresh wizard always starts with one blank row, and leaving
      // it there after an import just adds visual clutter the user has to
      // manually delete.
      setRows((prev) => {
        const nonEmpty = prev.filter((r) => r.key.trim() || r.value.trim());
        return [...nonEmpty, ...parsed];
      });
    });

    e.target.value = ""; // allow importing the same file again if needed
  }

  function handleDeploy() {
    // Only rows with a real key are sent — an entirely blank starter row
    // left untouched shouldn't become a request to create an env var with
    // an empty name.
    onDeploy(rows.filter((row) => row.key.trim()));
  }

  return (
    <NewProjectShell
      step={2}
      title="Environment variables"
      description="Added to production, preview and development. You can change them later on the project's Environment variables page."
      aside={<ProjectSummaryCard summary={summary} />}
      footer={
        <>
          <Button variant="secondary" icon={ArrowLeft} onClick={onBack} disabled={deploying}>
            Back
          </Button>
          <Button variant="primary" icon={Rocket} loading={deploying} onClick={handleDeploy}>
            Deploy
          </Button>
        </>
      }
    >
      <Card className="overflow-hidden">
        <div className={cn(ROW_GRID, "border-b border-border px-4 py-2 text-caption text-text-subtle")} aria-hidden>
          <span>Key</span>
          <span>Value</span>
          <span className="w-8" />
        </div>
        <div className="flex flex-col py-2">
          {rows.length === 0 ? (
            <p className="px-4 py-4 text-body text-text-subtle">No variables. You can deploy without any.</p>
          ) : (
            rows.map((row, i) => (
              <EnvVarRow
                key={i}
                row={row}
                index={i}
                idPrefix={idPrefix}
                onChange={(next) => updateRow(i, next)}
                onRemove={() => removeRow(i)}
              />
            ))
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
          <Button variant="secondary" size="sm" icon={Plus} onClick={addRow} disabled={deploying}>
            Add variable
          </Button>
          <Button variant="ghost" size="sm" icon={Upload} onClick={() => fileInput.current?.click()} disabled={deploying}>
            Import .env
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".env,text/plain"
            onChange={handleImportEnvFile}
            className="hidden"
            tabIndex={-1}
            aria-hidden
          />
        </div>
      </Card>
    </NewProjectShell>
  );
}
