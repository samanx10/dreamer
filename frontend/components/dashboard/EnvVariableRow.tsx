"use client";

import { Copy, Eye, EyeOff, Lock, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge } from "@/components/ui/Badge";
import { CopyButton } from "@/components/ui/CopyButton";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/Menu";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { ApiError, describeApiError, revealEnvVariable } from "@/lib/dashboard-api";
import type { EnvironmentTarget, EnvVariable } from "@/lib/dashboard-types";
import { cn } from "@/lib/utils";

export const ENVIRONMENT_LABEL: Record<EnvironmentTarget, string> = {
  PRODUCTION: "Production",
  PREVIEW: "Preview",
  DEVELOPMENT: "Development",
};

const ENVIRONMENT_ORDER: EnvironmentTarget[] = ["PRODUCTION", "PREVIEW", "DEVELOPMENT"];

/** Shared column template so the header row and every row line up. */
export const ENV_ROW_GRID =
  "md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)_minmax(0,4fr)_5rem_2rem] md:items-center md:gap-4";

const MASK = "••••••••••••";

function revealErrorMessage(err: unknown): string {
  // The reveal endpoint is rate limited per IP and per project.
  if (err instanceof ApiError && (err.code === "RATE_LIMITED" || err.code === "REVEAL_RATE_LIMITED")) {
    return "Too many reveals in a short time. Wait a few minutes, then try again.";
  }
  return describeApiError(err, "Couldn't reveal this value. Try again.");
}

export function EnvVariableRow({
  envVariable,
  onEdit,
  onDelete,
}: {
  envVariable: EnvVariable;
  onEdit: () => void;
  /** Throws (already toasted) on failure, which keeps the confirm dialog open. */
  onDelete: () => Promise<void>;
}) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const { key, isSecret } = envVariable;
  const isShown = revealed !== null;
  // Plain values come with the list; secrets need the rate-limited reveal call.
  const copyValue = isSecret ? revealed : envVariable.value;

  async function toggleReveal() {
    if (isShown) {
      setRevealed(null);
      return;
    }
    setRevealError(null);
    if (!isSecret) {
      setRevealed(envVariable.value ?? "");
      return;
    }
    setRevealing(true);
    try {
      setRevealed(await revealEnvVariable(envVariable.id));
    } catch (err) {
      setRevealError(revealErrorMessage(err));
    } finally {
      setRevealing(false);
    }
  }

  const environments = ENVIRONMENT_ORDER.filter((env) => envVariable.environments.includes(env));

  return (
    <li className={cn("flex flex-col gap-2 px-4 py-3 transition-colors duration-instant hover:bg-surface-hover/50", ENV_ROW_GRID)}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-mono text-body-strong text-text" title={key}>
            {key}
          </span>
          {envVariable.description && (
            <span className="truncate text-caption text-text-subtle" title={envVariable.description}>
              {envVariable.description}
            </span>
          )}
        </div>
        {/* On small screens the menu sits next to the key. */}
        <div className="md:hidden">
          <RowMenu keyName={key} onEdit={onEdit} onDelete={() => setConfirmingDelete(true)} />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-1">
          {isSecret && (
            <span className="shrink-0 text-text-subtle" title="Secret">
              <Lock width={12} height={12} strokeWidth={1.75} aria-hidden />
              <span className="sr-only">Secret value</span>
            </span>
          )}
          <span
            className={cn(
              "min-w-0 flex-1 truncate font-mono text-body",
              isShown ? "text-text" : "text-text-subtle",
            )}
            title={isShown ? revealed || "(empty)" : undefined}
          >
            {isShown ? revealed || <span className="font-sans italic">Empty</span> : isSecret ? envVariable.maskedValue || MASK : MASK}
          </span>
          <IconButton
            icon={isShown ? EyeOff : Eye}
            label={isShown ? `Hide ${key}` : `Reveal ${key}`}
            size="sm"
            loading={revealing}
            onClick={() => void toggleReveal()}
          />
          {copyValue !== null ? (
            <CopyButton value={copyValue} label={`Copy ${key}`} />
          ) : (
            <IconButton icon={Copy} label={`Copy ${key}`} size="sm" disabled disabledReason="Reveal the secret to copy it" />
          )}
        </div>
        {revealError && (
          <p role="alert" className="text-caption text-danger">
            {revealError}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {environments.map((env) => (
          <Badge key={env}>{ENVIRONMENT_LABEL[env]}</Badge>
        ))}
      </div>

      <span className="text-caption text-text-subtle tabular md:text-right">
        <span className="md:sr-only">Updated </span>
        <RelativeTime date={envVariable.updatedAt} />
      </span>

      <div className="hidden justify-end md:flex">
        <RowMenu keyName={key} onEdit={onEdit} onDelete={() => setConfirmingDelete(true)} />
      </div>

      <AlertDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete ${key}?`}
        description="It's removed from every environment. Deployments that are already running keep their copy until you redeploy."
        confirmLabel="Delete variable"
        onConfirm={onDelete}
      />
    </li>
  );
}

function RowMenu({ keyName, onEdit, onDelete }: { keyName: string; onEdit: () => void; onDelete: () => void }) {
  return (
    <Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${keyName}`} size="sm" />}>
      <MenuItem icon={Pencil} onClick={onEdit}>
        Edit
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={Trash2} tone="danger" onClick={onDelete}>
        Delete
      </MenuItem>
    </Menu>
  );
}
