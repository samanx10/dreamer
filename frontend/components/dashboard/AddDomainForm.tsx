"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Input";

// Mirrors DOMAIN_REGEX in the API's custom-domain.types.ts; the API stays the authority.
const DOMAIN_PATTERN = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/i;

/** "https://www.MyApp.com/path" becomes "www.myapp.com", so pasting a URL just works. */
function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.$/, "");
}

/** Add a custom domain in a Dialog. API failures are toasted; the field keeps its value. */
export function AddDomainDialog({
  open,
  onOpenChange,
  existingDomains,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingDomains: string[];
  onSubmit: (domain: string) => Promise<void>;
}) {
  const formId = useId();
  const [domain, setDomain] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const normalized = normalizeDomain(domain);
  const problem = !normalized
    ? "Enter a domain."
    : !DOMAIN_PATTERN.test(normalized)
      ? "Enter a domain like myapp.com or www.myapp.com."
      : existingDomains.includes(normalized)
        ? `${normalized} is already added to this project.`
        : undefined;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (problem) return;
    setSubmitting(true);
    try {
      await onSubmit(normalized);
    } catch {
      // Reported by the mutation toast.
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title="Add domain"
      description="Use a domain you own. Next, you'll add two DNS records at your registrar."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={submitting}>
            Add domain
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate>
        <TextField
          label="Domain"
          mono
          autoFocus
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
          placeholder="www.myapp.com"
          value={domain}
          onChange={(event) => setDomain(event.target.value)}
          helper={normalized && normalized !== domain.trim() && !problem ? `Will add ${normalized}` : undefined}
          error={attempted ? problem : undefined}
        />
      </form>
    </Dialog>
  );
}
