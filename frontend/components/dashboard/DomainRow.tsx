"use client";

import { ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CopyButton } from "@/components/ui/CopyButton";
import { IconButton } from "@/components/ui/IconButton";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { focusRing } from "@/components/ui/styles";
import { verifyCustomDomain } from "@/lib/dashboard-api";
import type { CustomDomain } from "@/lib/dashboard-types";
import { cn } from "@/lib/utils";

const SSL: Record<CustomDomain["sslStatus"], { label: string; tone: BadgeTone }> = {
  pending: { label: "Certificate pending", tone: "neutral" },
  issuing: { label: "Issuing certificate", tone: "warning" },
  active: { label: "HTTPS active", tone: "success" },
  error: { label: "Certificate error", tone: "danger" },
};

const RECORD_GRID = "sm:grid sm:grid-cols-[4rem_minmax(0,2fr)_minmax(0,3fr)] sm:items-center sm:gap-4";

function RecordValue({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1 truncate font-mono text-body text-text" title={value}>
        {value}
      </span>
      <CopyButton value={value} label={label} />
    </span>
  );
}

export function DomainRow({
  domain,
  onVerified,
  onDelete,
}: {
  domain: CustomDomain;
  onVerified: (updated: CustomDomain) => void;
  /** Throws (already toasted) on failure, which keeps the confirm dialog open. */
  onDelete: () => Promise<void>;
}) {
  const [verifying, setVerifying] = useState(false);
  const ssl = SSL[domain.sslStatus];
  const records = [
    ...(domain.dns.verification
      ? [{ type: domain.dns.verification.type, name: domain.dns.verification.host, value: domain.dns.verification.value }]
      : []),
    { type: domain.dns.routing.type, name: domain.domain, value: domain.dns.routing.value },
  ];

  async function handleVerify() {
    setVerifying(true);
    try {
      onVerified(await verifyCustomDomain(domain.id));
    } catch {
      // Reported by the mutation toast (for example "TXT record not found yet").
    } finally {
      setVerifying(false);
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {domain.verified && domain.sslStatus === "active" ? (
              <a
                href={`https://${domain.domain}`}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  "inline-flex min-w-0 items-center gap-1 rounded-chip font-mono text-body-strong text-text hover:underline",
                  focusRing,
                )}
              >
                <span className="truncate">{domain.domain}</span>
                <ExternalLink width={12} height={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <span className="truncate font-mono text-body-strong text-text">{domain.domain}</span>
            )}
            {domain.verified ? (
              <>
                <Badge tone="success">Verified</Badge>
                <Badge tone={ssl.tone}>{ssl.label}</Badge>
              </>
            ) : (
              <Badge tone="warning">Waiting for DNS</Badge>
            )}
          </div>
          <span className="text-caption text-text-subtle">
            {domain.verified && domain.verifiedAt ? (
              <RelativeTime date={domain.verifiedAt} prefix="Verified" />
            ) : (
              <RelativeTime date={domain.createdAt} prefix="Added" />
            )}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!domain.verified && (
            <Button size="sm" icon={RefreshCw} loading={verifying} onClick={() => void handleVerify()}>
              Verify
            </Button>
          )}
          <AlertDialog
            trigger={<IconButton icon={Trash2} label={`Remove ${domain.domain}`} size="sm" />}
            title={`Remove ${domain.domain}?`}
            description="Requests to this domain stop reaching the project. The default URL keeps working. You can add the domain again later."
            confirmLabel="Remove domain"
            onConfirm={onDelete}
          />
        </div>
      </div>

      {!domain.verified && (
        <div className="flex flex-col gap-3 border-t border-border p-4">
          <p className="text-body text-text-muted">
            Add these records at your DNS provider, then press Verify. New records can take a few minutes to propagate.
          </p>
          <div>
            <div className={cn("hidden pb-2 text-caption text-text-subtle", RECORD_GRID)} aria-hidden>
              <span>Type</span>
              <span>Name</span>
              <span>Value</span>
            </div>
            <ul className="flex flex-col divide-y divide-border border-y border-border" aria-label={`DNS records for ${domain.domain}`}>
              {records.map((record) => (
                <li key={record.type} className={cn("flex flex-col gap-1 py-2", RECORD_GRID)}>
                  <span>
                    <Badge mono>{record.type}</Badge>
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-12 shrink-0 text-caption text-text-subtle sm:hidden">Name</span>
                    <RecordValue value={record.name} label={`Copy ${record.type} name`} />
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-12 shrink-0 text-caption text-text-subtle sm:hidden">Value</span>
                    <RecordValue value={record.value} label={`Copy ${record.type} value`} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-caption text-text-subtle">
            For an apex domain (no www), use your provider&apos;s ALIAS, ANAME or CNAME flattening instead of a plain CNAME.
          </p>
        </div>
      )}
    </Card>
  );
}
