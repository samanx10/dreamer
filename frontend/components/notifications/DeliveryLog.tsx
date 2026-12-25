"use client";

import { ChevronRight, RotateCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { CopyButton } from "@/components/ui/CopyButton";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Select } from "@/components/ui/Select";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { focusRing, focusRingInset } from "@/components/ui/styles";
import { formatAbsoluteTime, pluralize } from "@/lib/format";
import { reportError } from "@/lib/mutation";
import { listDeliveries, redeliver, type DeliveryStatus, type NotificationChannel, type NotificationDelivery } from "@/lib/notifications-api";
import { cn } from "@/lib/utils";
import { EVENT_LABELS } from "./channel-meta";

const STATUS: Record<DeliveryStatus, { label: string; tone: BadgeTone }> = {
  PENDING: { label: "Waiting", tone: "warning" },
  SENDING: { label: "Sending", tone: "accent" },
  DELIVERED: { label: "Delivered", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
};

type StatusFilter = "ALL" | "DELIVERED" | "FAILED" | "PENDING";
const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "FAILED", label: "Failed" },
  { value: "PENDING", label: "Waiting" },
];

/** While something is on its way, the log re-reads itself. */
const POLL_MS = 4000;

/** `version` changes when the page knows something new was sent. */
export function DeliveryLog({
  projectId,
  channels,
  version,
  onRedelivered,
}: {
  projectId: string;
  channels: NotificationChannel[];
  version: number;
  onRedelivered: () => void;
}) {
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [channelId, setChannelId] = useState("ALL");
  const [page, setPage] = useState<{ deliveries: NotificationDelivery[]; nextCursor: string | null } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const load = useCallback(
    (cursor?: string) =>
      listDeliveries(projectId, {
        status: status === "ALL" ? undefined : status,
        channelId: channelId === "ALL" ? undefined : channelId,
        cursor,
      }),
    [projectId, status, channelId],
  );

  const inFlight = page?.deliveries.some((d) => d.status === "PENDING" || d.status === "SENDING") ?? false;

  useEffect(() => {
    let cancelled = false;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      load()
        .then((next) => {
          if (cancelled) return;
          // Keep any older pages that were loaded: replace the rows this read covers.
          setPage((prev) => {
            if (!prev || prev.deliveries.length <= next.deliveries.length || next.deliveries.length === 0) return next;
            const fresh = new Set(next.deliveries.map((d) => d.id));
            const oldest = next.deliveries[next.deliveries.length - 1]!.createdAt;
            const older = prev.deliveries.filter((d) => !fresh.has(d.id) && d.createdAt < oldest);
            return { deliveries: [...next.deliveries, ...older], nextCursor: older.length > 0 ? prev.nextCursor : next.nextCursor };
          });
          setError(null);
        })
        .catch((err) => {
          if (!cancelled) setError(err);
        });
    };
    read();
    const timer = inFlight ? window.setInterval(read, POLL_MS) : undefined;
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load, version, retryKey, inFlight]);

  function filterBy(change: () => void) {
    change();
    setPage(null);
  }

  async function loadMore() {
    if (!page?.nextCursor) return;
    setLoadingMore(true);
    try {
      const next = await load(page.nextCursor);
      setPage((prev) => ({ deliveries: [...(prev?.deliveries ?? []), ...next.deliveries], nextCursor: next.nextCursor }));
    } catch (err) {
      reportError("Couldn't load more deliveries", err);
    } finally {
      setLoadingMore(false);
    }
  }

  function replace(delivery: NotificationDelivery) {
    setPage((prev) => prev && { ...prev, deliveries: prev.deliveries.map((d) => (d.id === delivery.id ? delivery : d)) });
    onRedelivered();
  }

  const filtered = status !== "ALL" || channelId !== "ALL";

  let body: React.ReactNode;
  if (error && !page) {
    body = <ErrorCallout title="Couldn't load deliveries" error={error} onRetry={() => setRetryKey((k) => k + 1)} />;
  } else if (!page) {
    body = (
      <SkeletonGroup label="Loading deliveries" className="flex flex-col divide-y divide-border rounded-card border border-border">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-11 items-center gap-3 px-4">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-4 w-40" />
          </div>
        ))}
      </SkeletonGroup>
    );
  } else if (page.deliveries.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-border px-4 py-8 text-center">
        <p className="text-body text-text-muted">
          {filtered ? "No deliveries match these filters." : "Nothing sent yet. Deliveries show up here after the next deployment, or when you send a test."}
        </p>
        {filtered && (
          <Button
            size="sm"
            onClick={() =>
              filterBy(() => {
                setStatus("ALL");
                setChannelId("ALL");
              })
            }
          >
            Clear filters
          </Button>
        )}
      </div>
    );
  } else {
    body = (
      <>
        <Card className="overflow-hidden">
          <ul aria-label="Deliveries" className="divide-y divide-border">
            {page.deliveries.map((delivery) => (
              <DeliveryRow key={delivery.id} projectId={projectId} delivery={delivery} onRedelivered={replace} />
            ))}
          </ul>
        </Card>
        {page.nextCursor && (
          <Button className="self-center" loading={loadingMore} onClick={() => void loadMore()}>
            Load more
          </Button>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="delivery-log" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <h2 id="delivery-log" className="text-title-sm text-text">
            Delivery log
          </h2>
          <p className="text-body text-text-muted">What was sent and what came back. Kept for 90 days.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs variant="segmented" aria-label="Status" items={FILTERS} value={status} onValueChange={(next) => filterBy(() => setStatus(next))} />
          {channels.length > 1 && (
            <Select
              aria-label="Channel"
              className="w-44"
              value={channels.some((c) => c.id === channelId) ? channelId : "ALL"}
              onValueChange={(next) => filterBy(() => setChannelId(next))}
              options={[{ value: "ALL", label: "All channels" }, ...channels.map((c) => ({ value: c.id, label: c.name }))]}
            />
          )}
        </div>
      </div>
      {body}
    </section>
  );
}

function DeliveryRow({
  projectId,
  delivery,
  onRedelivered,
}: {
  projectId: string;
  delivery: NotificationDelivery;
  onRedelivered: (delivery: NotificationDelivery) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const { label, tone } = STATUS[delivery.status];
  const detailId = `delivery-${delivery.id}`;
  const finished = delivery.status === "DELIVERED" || delivery.status === "FAILED";

  async function again() {
    setSending(true);
    try {
      onRedelivered(await redeliver(projectId, delivery.id));
    } catch {
      // Reported by the mutation toast.
    } finally {
      setSending(false);
    }
  }

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-body transition-colors duration-instant hover:bg-surface-hover",
          focusRingInset,
        )}
      >
        <ChevronRight
          width={14}
          height={14}
          strokeWidth={1.75}
          aria-hidden
          className={cn("shrink-0 text-text-subtle transition-transform duration-fast motion-reduce:transition-none", open && "rotate-90")}
        />
        <span className="w-20 shrink-0">
          <Badge tone={tone}>{label}</Badge>
        </span>
        <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
          <span className="truncate text-text">{EVENT_LABELS[delivery.event]}</span>
          <span className="truncate text-caption text-text-subtle">{delivery.channel.name}</span>
        </span>
        <span className="shrink-0 text-caption text-text-subtle">
          <RelativeTime date={delivery.createdAt} />
        </span>
      </button>

      {open && (
        <div id={detailId} className="flex flex-col gap-3 border-t border-border bg-bg px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-caption text-text-subtle">
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              {delivery.deployment && (
                <Link
                  href={`/project/${projectId}/deployments/${delivery.deployment.id}`}
                  className={cn("rounded-chip font-mono text-text underline underline-offset-2", focusRing)}
                >
                  {delivery.deployment.slug}
                </Link>
              )}
              <span className="flex min-w-0 items-center gap-1">
                Delivery <span className="truncate font-mono text-text-muted">{delivery.id.slice(0, 8)}</span>
                <CopyButton value={delivery.id} label="Copy delivery ID" />
              </span>
              {delivery.status === "PENDING" && delivery.nextAttemptAt && delivery.attempts.length > 0 && (
                <span>Next try at {formatAbsoluteTime(delivery.nextAttemptAt)}</span>
              )}
            </span>
            <Button size="sm" icon={RotateCw} loading={sending} disabled={!finished} disabledReason={finished ? undefined : "Still being sent"} onClick={() => void again()}>
              Redeliver
            </Button>
          </div>
          {delivery.attempts.length === 0 ? (
            <p className="text-body text-text-muted">Not tried yet.</p>
          ) : (
            <ol aria-label={pluralize(delivery.attemptCount, "attempt")} className="flex flex-col divide-y divide-border border-y border-border">
              {delivery.attempts.map((attempt) => (
                <li key={attempt.number} className="flex flex-col gap-1.5 py-2.5 text-body">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-text">Attempt {attempt.number}</span>
                    {attempt.responseStatus !== null && (
                      <Badge mono tone={attempt.ok ? "success" : "danger"}>
                        {attempt.responseStatus}
                      </Badge>
                    )}
                    <span className="text-caption text-text-subtle tabular">{attempt.durationMs.toLocaleString("en-US")} ms</span>
                    <span className="text-caption text-text-subtle">
                      <RelativeTime date={attempt.createdAt} />
                    </span>
                  </span>
                  {attempt.error && <span className="text-text-muted">{attempt.error}</span>}
                  {attempt.responseBody && (
                    <pre
                      tabIndex={0}
                      aria-label="Response body"
                      className={cn(
                        "max-h-40 overflow-auto rounded-control border border-border bg-surface p-2 font-mono text-caption break-words whitespace-pre-wrap text-text-muted",
                        focusRing,
                      )}
                    >
                      {attempt.responseBody}
                    </pre>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}
