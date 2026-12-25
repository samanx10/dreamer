"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, TextField } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { ChannelType, CreateChannelInput, NotificationChannel, UpdateChannelInput } from "@/lib/notifications-api";
import { CHANNEL_META, CHANNEL_TYPES } from "./channel-meta";

function urlProblem(url: string): string | undefined {
  if (!url) return "Enter a URL.";
  try {
    new URL(url);
    return undefined;
  } catch {
    return "Enter a full URL, starting with https://.";
  }
}

/** Shared frame: a form in a Dialog that stays open with its values when the API says no (already toasted). */
function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  valid,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  valid: boolean;
  onSubmit: () => Promise<void>;
  children: (attempted: boolean) => React.ReactNode;
}) {
  const formId = useId();
  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (!valid) return;
    setSubmitting(true);
    try {
      await onSubmit();
    } catch {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={submitting}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {children(attempted)}
      </form>
    </Dialog>
  );
}

/** Remount (change `key`) for each open so the fields start fresh. */
export function AddChannelDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: CreateChannelInput) => Promise<void>;
}) {
  const [type, setType] = useState<ChannelType>("SLACK");
  /** null until typed: follows the type until then. */
  const [name, setName] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [onSuccess, setOnSuccess] = useState(true);
  const [onFailure, setOnFailure] = useState(true);

  const meta = CHANNEL_META[type];
  const finalName = (name ?? meta.label).trim();
  const nameError = finalName ? undefined : "Enter a name.";
  const urlError = urlProblem(url.trim());
  const eventsError = onSuccess || onFailure ? undefined : "Choose at least one.";

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add channel"
      submitLabel="Add channel"
      valid={!nameError && !urlError && !eventsError}
      onSubmit={() =>
        onSubmit({
          type,
          name: finalName,
          url: url.trim(),
          notifyOnSuccess: onSuccess,
          notifyOnFailure: onFailure,
        })
      }
    >
      {(attempted) => (
        <>
          <Field label="Send to">
            {({ id, "aria-describedby": describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={type}
                onValueChange={setType}
                options={CHANNEL_TYPES.map((value) => ({ value, label: CHANNEL_META[value].label }))}
              />
            )}
          </Field>
          <TextField
            label="URL"
            mono
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={meta.placeholder}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            helper={meta.urlHelper}
            error={attempted ? urlError : undefined}
          />
          <TextField
            label="Name"
            autoComplete="off"
            maxLength={80}
            value={name ?? meta.label}
            onChange={(event) => setName(event.target.value)}
            error={attempted ? nameError : undefined}
          />
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 text-body-strong text-text">Tell me when</legend>
            <Switch label="A deployment goes live" checked={onSuccess} onCheckedChange={setOnSuccess} />
            <Switch label="A deployment fails" checked={onFailure} onCheckedChange={setOnFailure} />
            {attempted && eventsError && (
              <p role="alert" className="text-caption text-danger">
                {eventsError}
              </p>
            )}
          </fieldset>
        </>
      )}
    </FormDialog>
  );
}

export function EditChannelDialog({
  channel,
  onClose,
  onSubmit,
}: {
  channel: NotificationChannel;
  onClose: () => void;
  onSubmit: (input: UpdateChannelInput) => Promise<void>;
}) {
  const [name, setName] = useState(channel.name);
  const [url, setUrl] = useState("");
  const nameError = name.trim() ? undefined : "Enter a name.";
  const urlError = url.trim() ? urlProblem(url.trim()) : undefined;

  return (
    <FormDialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={`Edit ${channel.name}`}
      submitLabel="Save"
      valid={!nameError && !urlError}
      onSubmit={() => onSubmit({ name: name.trim(), ...(url.trim() ? { url: url.trim() } : {}) })}
    >
      {(attempted) => (
        <>
          <TextField label="Name" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} error={attempted ? nameError : undefined} />
          <TextField
            label="New URL"
            hint="Optional"
            mono
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={CHANNEL_META[channel.type].placeholder}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            helper={`Leave empty to keep ${channel.target}.`}
            error={attempted ? urlError : undefined}
          />
        </>
      )}
    </FormDialog>
  );
}
