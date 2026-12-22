"use client";

import { KeyRound, Plus, Search, SearchX, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { EnvVariableDialog, type EnvVariableFormValues } from "@/components/dashboard/EnvVariableForm";
import { ENV_ROW_GRID, ENVIRONMENT_LABEL, EnvVariableRow } from "@/components/dashboard/EnvVariableRow";
import { RedeployCallout } from "@/components/settings/RedeployCallout";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toaster";
import { createEnvVariable, deleteEnvVariable, listEnvVariables, updateEnvVariable } from "@/lib/dashboard-api";
import type { EnvironmentTarget, EnvVariable } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { reportError } from "@/lib/mutation";
import { useProject } from "@/lib/project-context";
import { cn } from "@/lib/utils";

const ALL_ENVIRONMENTS: EnvironmentTarget[] = ["PRODUCTION", "PREVIEW", "DEVELOPMENT"];
/** Search appears once the list is long enough to need it. */
const SEARCH_THRESHOLD = 10;

type EnvFilter = "ALL" | EnvironmentTarget;
type DialogState = { mode: "create" } | { mode: "edit"; variable: EnvVariable } | null;

interface ParsedVariable {
  key: string;
  value: string;
  environments: EnvironmentTarget[];
}

function parseEnvFileContents(raw: string): ParsedVariable[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const withoutExport = line.replace(/^export\s+/, "");
      const eqIndex = withoutExport.indexOf("=");
      if (eqIndex === -1) return null;
      const key = withoutExport.slice(0, eqIndex).trim();
      let value = withoutExport.slice(eqIndex + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      return key ? { key, value, environments: [...ALL_ENVIRONMENTS] } : null;
    })
    .filter((row): row is ParsedVariable => row !== null);
}

function byKey(a: EnvVariable, b: EnvVariable) {
  return a.key.localeCompare(b.key);
}

export default function EnvVariablesPage() {
  const { project } = useProject();
  const [variables, setVariables] = useState<EnvVariable[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);
  const [filter, setFilter] = useState<EnvFilter>("ALL");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<DialogState>(null);
  // Remounts the dialog on every open so its fields start fresh.
  const [dialogKey, setDialogKey] = useState(0);
  const [needsRedeploy, setNeedsRedeploy] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const data = await listEnvVariables(project.id);
    setVariables(data);
    setError(null);
  }, [project.id]);

  useEffect(() => {
    let cancelled = false;
    listEnvVariables(project.id)
      .then((data) => {
        if (cancelled) return;
        setVariables(data);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  async function retry() {
    setRetrying(true);
    try {
      await reload();
    } catch (err) {
      setError(err);
    } finally {
      setRetrying(false);
    }
  }

  function openDialog(next: Exclude<DialogState, null>) {
    setDialogKey((key) => key + 1);
    setDialog(next);
  }

  async function handleCreate(values: EnvVariableFormValues) {
    const created = await createEnvVariable(project.id, {
      ...values,
      description: values.description || undefined,
    });
    setVariables((prev) => [...(prev ?? []), created]);
    setDialog(null);
    setNeedsRedeploy(true);
  }

  async function handleUpdate(original: EnvVariable, values: EnvVariableFormValues) {
    // An empty value on a secret means "keep the stored one".
    const sendValue = values.value !== "" || !original.isSecret;
    const updated = await updateEnvVariable(original.id, {
      ...(sendValue ? { value: values.value } : {}),
      environments: values.environments,
      isSecret: values.isSecret,
      description: values.description,
    });
    setVariables((prev) => prev?.map((v) => (v.id === original.id ? updated : v)) ?? null);
    setDialog(null);
    setNeedsRedeploy(true);
  }

  async function handleDelete(id: string) {
    await deleteEnvVariable(id);
    setVariables((prev) => prev?.filter((v) => v.id !== id) ?? null);
    setNeedsRedeploy(true);
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const parsed = parseEnvFileContents(await file.text());
    if (parsed.length === 0) {
      toast.error("No variables found", { description: `${file.name} has no KEY=value lines.` });
      return;
    }

    const existing = new Set((variables ?? []).map((v) => v.key));
    const toAdd = parsed.filter((row) => !existing.has(row.key));
    const skipped = parsed.length - toAdd.length;
    if (toAdd.length === 0) {
      toast.info("Nothing to import", { description: `Every key in ${file.name} already exists.` });
      return;
    }

    // Batch: per-variable toasts are silenced and one summary is shown.
    setImporting(true);
    let added = 0;
    try {
      for (const row of toAdd) {
        await createEnvVariable(project.id, row, { silent: true });
        added++;
      }
      toast.success(`Imported ${pluralize(added, "variable")}`, {
        description: skipped > 0 ? `${file.name} · skipped ${pluralize(skipped, "existing key")}` : file.name,
      });
    } catch (err) {
      reportError(added > 0 ? `Imported ${pluralize(added, "variable")}, then stopped` : "Couldn't import variables", err);
    } finally {
      setImporting(false);
      if (added > 0) setNeedsRedeploy(true);
      reload().catch(setError);
    }
  }

  const sorted = useMemo(() => (variables ? [...variables].sort(byKey) : []), [variables]);
  const counts = useMemo(() => {
    const result: Record<EnvFilter, number> = { ALL: sorted.length, PRODUCTION: 0, PREVIEW: 0, DEVELOPMENT: 0 };
    for (const v of sorted) for (const env of v.environments) result[env]++;
    return result;
  }, [sorted]);

  const showSearch = sorted.length > SEARCH_THRESHOLD;
  const needle = showSearch ? query.trim().toLowerCase() : "";
  const visible = sorted.filter(
    (v) =>
      (filter === "ALL" || v.environments.includes(filter)) &&
      (!needle || v.key.toLowerCase().includes(needle) || v.description?.toLowerCase().includes(needle)),
  );

  const addButton = (
    <Button icon={Plus} onClick={() => openDialog({ mode: "create" })} disabled={!variables}>
      Add variable
    </Button>
  );
  const importButton = (
    <Button variant="ghost" icon={Upload} loading={importing} onClick={() => fileInputRef.current?.click()} disabled={!variables}>
      Import .env
    </Button>
  );

  let body: React.ReactNode;
  if (error && !variables) {
    body = <ErrorCallout title="Couldn't load environment variables" error={error} onRetry={() => void retry()} retrying={retrying} />;
  } else if (!variables) {
    body = <EnvSkeleton />;
  } else if (sorted.length === 0) {
    body = (
      <EmptyState
        icon={KeyRound}
        title="No environment variables"
        description="Add API keys, database URLs and other configuration. Values are encrypted and passed to your builds."
        action={addButton}
        secondaryAction={importButton}
      />
    );
  } else {
    const filterLabel = filter === "ALL" ? "any environment" : ENVIRONMENT_LABEL[filter];
    body = (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            variant="segmented"
            aria-label="Environment"
            value={filter}
            onValueChange={setFilter}
            items={[
              { value: "ALL", label: "All", count: counts.ALL },
              ...ALL_ENVIRONMENTS.map((env) => ({ value: env, label: ENVIRONMENT_LABEL[env], count: counts[env] })),
            ]}
          />
          {showSearch && (
            <div className="relative sm:w-64">
              <Search
                width={14}
                height={14}
                strokeWidth={1.75}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-subtle"
              />
              <Input
                type="search"
                size="sm"
                aria-label="Search variables"
                placeholder="Search keys"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-8"
              />
            </div>
          )}
        </div>

        <Card className="overflow-hidden">
          <div className={cn("hidden border-b border-border px-4 py-2 text-caption text-text-subtle", ENV_ROW_GRID)} aria-hidden>
            <span>Key</span>
            <span>Value</span>
            <span>Environments</span>
            <span className="text-right">Updated</span>
            <span />
          </div>
          {visible.length > 0 ? (
            <ul className="divide-y divide-border" aria-label="Environment variables">
              {visible.map((variable) => (
                <EnvVariableRow
                  key={variable.id}
                  envVariable={variable}
                  onEdit={() => openDialog({ mode: "edit", variable })}
                  onDelete={() => handleDelete(variable.id)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              size="inline"
              icon={SearchX}
              title="No variables match"
              description={needle ? `Nothing matches “${query.trim()}” in ${filterLabel}.` : `No variables are set for ${filterLabel}.`}
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setFilter("ALL");
                    setQuery("");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        level={2}
        title="Environment variables"
        description="Encrypted at rest and passed to your builds. Changes apply to the next deployment."
        meta={variables && sorted.length > 0 ? <span className="tabular">{pluralize(sorted.length, "variable")}</span> : undefined}
        actions={
          variables && sorted.length > 0 ? (
            <>
              {importButton}
              {addButton}
            </>
          ) : undefined
        }
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".env,text/plain"
        onChange={(event) => void handleImportFile(event)}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
      />

      {needsRedeploy && (
        <RedeployCallout
          projectId={project.id}
          title="Redeploy to apply your changes"
          onDismiss={() => setNeedsRedeploy(false)}
        >
          The live deployment keeps the values it was built with until the next deployment.
        </RedeployCallout>
      )}

      {body}

      {dialog && (
        <EnvVariableDialog
          key={dialogKey}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          initial={dialog.mode === "edit" ? dialog.variable : undefined}
          existingKeys={sorted.map((v) => v.key)}
          onSubmit={(values) => (dialog.mode === "edit" ? handleUpdate(dialog.variable, values) : handleCreate(values))}
        />
      )}
    </div>
  );
}

function EnvSkeleton() {
  return (
    <SkeletonGroup label="Loading environment variables" className="flex flex-col gap-3">
      <Skeleton className="h-8 w-80 max-w-full" />
      <Card className="overflow-hidden">
        <div className="hidden border-b border-border px-4 py-2 md:block">
          <Skeleton className="h-4 w-1/2" />
        </div>
        <div className="divide-y divide-border">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={cn("flex flex-col gap-2 px-4 py-3", ENV_ROW_GRID)}>
              <Skeleton className="h-5 w-40 max-w-full" />
              <Skeleton className="h-5 w-48 max-w-full" />
              <div className="flex gap-1">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-16" />
              </div>
              <Skeleton className="h-4 w-14 md:ml-auto" />
              <Skeleton className="hidden size-7 md:block" />
            </div>
          ))}
        </div>
      </Card>
    </SkeletonGroup>
  );
}
