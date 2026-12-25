"use client";

import { Bell, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AddChannelDialog } from "@/components/notifications/ChannelDialog";
import { ChannelRow } from "@/components/notifications/ChannelRow";
import { DeliveryLog } from "@/components/notifications/DeliveryLog";
import { SigningSecretDialog } from "@/components/notifications/SigningSecretDialog";
import { Button } from "@/components/ui/Button";
import { ErrorCallout } from "@/components/ui/Callout";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { createChannel, listChannels, type CreateChannelInput, type NotificationChannel } from "@/lib/notifications-api";
import { useProject } from "@/lib/project-context";

export default function NotificationsPage() {
  const { project } = useProject();
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retrying, setRetrying] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const [secret, setSecret] = useState<{ value: string; rotated: boolean } | null>(null);
  /** Bumped when something was sent, so the log reads again. */
  const [sent, setSent] = useState(0);

  const load = useCallback(async () => {
    try {
      setChannels(await listChannels(project.id));
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [project.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read; state is set after the request
    void load();
  }, [load]);

  async function retry() {
    setRetrying(true);
    await load();
    setRetrying(false);
  }

  function openAdd() {
    setDialogKey((key) => key + 1);
    setAdding(true);
  }

  async function handleCreate(input: CreateChannelInput) {
    const { channel, signingSecret } = await createChannel(project.id, input);
    setChannels((prev) => [...(prev ?? []), channel]);
    setAdding(false);
    if (signingSecret) setSecret({ value: signingSecret, rotated: false });
  }

  function handleSent() {
    setSent((n) => n + 1);
    void load(); // "Last delivered" on the rows
  }

  const addButton = (
    <Button icon={Plus} onClick={openAdd}>
      Add channel
    </Button>
  );

  let body: React.ReactNode;
  if (error && !channels) {
    body = <ErrorCallout title="Couldn't load channels" error={error} onRetry={() => void retry()} retrying={retrying} />;
  } else if (!channels) {
    body = (
      <SkeletonGroup label="Loading channels" className="flex flex-col gap-3">
        {[0, 1].map((i) => (
          <Card key={i} className="flex items-center justify-between gap-3 p-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
            <Skeleton className="h-7 w-24" />
          </Card>
        ))}
      </SkeletonGroup>
    );
  } else if (channels.length === 0) {
    body = (
      <EmptyState
        icon={Bell}
        title="No channels yet"
        description="Send deployment news to Slack, Discord or your own server."
        action={addButton}
      />
    );
  } else {
    body = (
      <ul aria-label="Channels" className="flex flex-col gap-3">
        {channels.map((channel) => (
          <li key={channel.id}>
            <ChannelRow
              projectId={project.id}
              channel={channel}
              onChange={(next) => setChannels((prev) => prev?.map((c) => (c.id === next.id ? next : c)) ?? null)}
              onDeleted={() => {
                setChannels((prev) => prev?.filter((c) => c.id !== channel.id) ?? null);
                setSent((n) => n + 1);
              }}
              onSecret={(value) => setSecret({ value, rotated: true })}
              onSent={handleSent}
            />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-6">
        <PageHeader
          level={2}
          title="Notifications"
          description="Hear about this project's deployments outside Dreamer. The bell at the top shows them either way."
          actions={channels && channels.length > 0 ? addButton : undefined}
        />
        {body}
      </div>
      {channels && channels.length > 0 && (
        <DeliveryLog projectId={project.id} channels={channels} version={sent} onRedelivered={() => void load()} />
      )}
      <AddChannelDialog
        key={dialogKey}
        open={adding}
        onOpenChange={setAdding}
        onSubmit={handleCreate}
      />
      {secret && <SigningSecretDialog secret={secret.value} rotated={secret.rotated} onClose={() => setSecret(null)} />}
    </div>
  );
}
