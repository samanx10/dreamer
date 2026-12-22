"use client";

import { Globe, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AddDomainDialog } from "@/components/dashboard/AddDomainForm";
import { ComingSoonStub } from "@/components/dashboard/ComingSoonStub";
import { DomainRow } from "@/components/dashboard/DomainRow";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { createCustomDomain, deleteCustomDomain, listCustomDomains } from "@/lib/dashboard-api";
import type { CustomDomain } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { useProject } from "@/lib/project-context";
import { getProductionUrl, useProjects } from "@/lib/projects-context";

const CUSTOM_DOMAINS_ENABLED = process.env.NEXT_PUBLIC_CUSTOM_DOMAINS_ENABLED === "true";

function stripProtocol(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export default function DomainsPage() {
  const { project } = useProject();
  const { findProject } = useProjects();
  const liveUrl = getProductionUrl(findProject(project.id));
  const defaultHost = liveUrl ? stripProtocol(liveUrl) : null;

  const header = (actions?: React.ReactNode) => (
    <PageHeader
      level={2}
      title="Domains"
      description={
        defaultHost ? (
          <>
            Serve this project from a domain you own. It stays reachable at{" "}
            <span className="font-mono text-text">{defaultHost}</span> either way.
          </>
        ) : (
          "Serve this project from a domain you own. The default URL keeps working either way."
        )
      }
      actions={actions}
    />
  );

  // The flag is checked before any request: a disabled feature makes no API calls.
  if (!CUSTOM_DOMAINS_ENABLED) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <ComingSoonStub
          icon={Globe}
          title="Custom domains aren't available yet"
          description={
            defaultHost
              ? `They're switched off on this Dreamer instance. The project is live at ${defaultHost}.`
              : "They're switched off on this Dreamer instance. Deploy the project to get its default URL."
          }
        />
      </div>
    );
  }

  return <DomainsManager header={header} />;
}

function DomainsManager({ header }: { header: (actions?: React.ReactNode) => React.ReactNode }) {
  const { project } = useProject();
  const [domains, setDomains] = useState<CustomDomain[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);

  const reload = useCallback(async () => {
    const data = await listCustomDomains(project.id);
    setDomains(data);
    setError(null);
  }, [project.id]);

  useEffect(() => {
    let cancelled = false;
    listCustomDomains(project.id)
      .then((data) => {
        if (cancelled) return;
        setDomains(data);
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

  function openAdd() {
    setDialogKey((key) => key + 1);
    setAdding(true);
  }

  async function handleCreate(domain: string) {
    const created = await createCustomDomain(project.id, domain);
    setDomains((prev) => [...(prev ?? []), created]);
    setAdding(false);
  }

  function handleVerified(updated: CustomDomain) {
    setDomains((prev) => prev?.map((d) => (d.id === updated.id ? updated : d)) ?? null);
  }

  async function handleDelete(id: string) {
    await deleteCustomDomain(id);
    setDomains((prev) => prev?.filter((d) => d.id !== id) ?? null);
  }

  const addButton = (
    <Button icon={Plus} onClick={openAdd}>
      Add domain
    </Button>
  );

  let body: React.ReactNode;
  if (error && !domains) {
    body = <ErrorCallout title="Couldn't load domains" error={error} onRetry={() => void retry()} retrying={retrying} />;
  } else if (!domains) {
    body = (
      <SkeletonGroup label="Loading domains" className="flex flex-col gap-3">
        {[0, 1].map((i) => (
          <Card key={i} className="flex items-center justify-between gap-3 p-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-56 max-w-full" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="h-7 w-20" />
          </Card>
        ))}
      </SkeletonGroup>
    );
  } else if (domains.length === 0) {
    body = (
      <EmptyState
        icon={Globe}
        title="No custom domains"
        description="Add a domain you own, then create the two DNS records we show you to verify it."
        action={addButton}
      />
    );
  } else {
    const pending = domains.filter((d) => !d.verified).length;
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-caption text-text-subtle tabular">
          {pluralize(domains.length, "domain")}
          {pending > 0 && ` · ${pending} waiting for DNS`}
        </p>
        <ul className="flex flex-col gap-3" aria-label="Custom domains">
          {domains.map((domain) => (
            <li key={domain.id}>
              <DomainRow domain={domain} onVerified={handleVerified} onDelete={() => handleDelete(domain.id)} />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header(domains && domains.length > 0 ? addButton : undefined)}
      {body}
      <AddDomainDialog
        key={dialogKey}
        open={adding}
        onOpenChange={setAdding}
        existingDomains={(domains ?? []).map((d) => d.domain.toLowerCase())}
        onSubmit={handleCreate}
      />
    </div>
  );
}
