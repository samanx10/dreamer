"use client";

import { KeyRound, MoreHorizontal, Pause, Pencil, Play, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/Menu";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Switch } from "@/components/ui/Switch";
import {
  deleteChannel,
  rotateSecret,
  sendTest,
  updateChannel,
  type NotificationChannel,
  type UpdateChannelInput,
} from "@/lib/notifications-api";
import { CHANNEL_META } from "./channel-meta";
import { EditChannelDialog } from "./ChannelDialog";

export function ChannelRow({
  projectId,
  channel,
  onChange,
  onDeleted,
  onSecret,
  onSent,
}: {
  projectId: string;
  channel: NotificationChannel;
  onChange: (channel: NotificationChannel) => void;
  onDeleted: () => void;
  /** A rotated secret, to show once. */
  onSecret: (secret: string) => void;
  /** A test went out: the log and "last delivery" are out of date. */
  onSent: () => void;
}) {
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<"edit" | "rotate" | "delete" | null>(null);
  const { icon: Icon, label } = CHANNEL_META[channel.type];
  const last = channel.lastDelivery;

  /** Switches move at once and go back if the save fails. */
  async function save(input: UpdateChannelInput) {
    setSaving(true);
    onChange({ ...channel, ...input } as NotificationChannel);
    try {
      onChange(await updateChannel(projectId, channel.id, input));
    } catch {
      onChange(channel);
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    try {
      const { status, attempts } = await sendTest(projectId, channel.id);
      if (status === "DELIVERED") toast.success("Test sent", { description: `${channel.name} accepted it.` });
      else toast.error("The test didn't arrive", { description: attempts[0]?.error ?? "See the delivery log." });
      onSent();
    } catch {
      // Reported by the mutation toast.
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="flex min-w-0 gap-3">
          <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-text-subtle" />
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="min-w-0 truncate text-body-strong text-text">{channel.name}</h3>
              {channel.name !== label && <Badge>{label}</Badge>}
              {!channel.enabled && <Badge tone="warning">Paused</Badge>}
            </div>
            <div className="truncate font-mono text-caption text-text-muted">{channel.target}</div>
            {last && (
              <p className="text-caption text-text-subtle">
                {last.status === "FAILED" ? (
                  <span className="text-danger">
                    <RelativeTime date={last.at} prefix="Last delivery failed" />
                  </span>
                ) : (
                  <RelativeTime date={last.at} prefix="Last delivered" />
                )}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" icon={Send} loading={testing} onClick={() => void test()}>
            Send test
          </Button>
          <Menu align="end" trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${channel.name}`} size="sm" />}>
            <MenuItem icon={Pencil} onClick={() => setDialog("edit")}>
              Edit
            </MenuItem>
            <MenuItem icon={channel.enabled ? Pause : Play} disabled={saving} onClick={() => void save({ enabled: !channel.enabled })}>
              {channel.enabled ? "Pause" : "Resume"}
            </MenuItem>
            {channel.type === "WEBHOOK" && (
              <MenuItem icon={KeyRound} onClick={() => setDialog("rotate")}>
                Rotate signing secret
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem icon={Trash2} tone="danger" onClick={() => setDialog("delete")}>
              Delete
            </MenuItem>
          </Menu>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:gap-10">
        <Switch
          label="Deployment goes live"
          checked={channel.notifyOnSuccess}
          disabled={saving}
          onCheckedChange={(next) => void save({ notifyOnSuccess: next })}
        />
        <Switch
          label="Deployment fails"
          checked={channel.notifyOnFailure}
          disabled={saving}
          onCheckedChange={(next) => void save({ notifyOnFailure: next })}
        />
      </div>

      {dialog === "edit" && (
        <EditChannelDialog
          channel={channel}
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            onChange(await updateChannel(projectId, channel.id, input));
            setDialog(null);
          }}
        />
      )}
      <AlertDialog
        open={dialog === "rotate"}
        onOpenChange={(next) => !next && setDialog(null)}
        title="Rotate the signing secret?"
        description="The current secret stops working right away. Until your server has the new one, it will reject deliveries as unsigned."
        confirmLabel="Rotate secret"
        onConfirm={async () => onSecret(await rotateSecret(projectId, channel.id))}
      />
      <AlertDialog
        open={dialog === "delete"}
        onOpenChange={(next) => !next && setDialog(null)}
        title={`Delete ${channel.name}?`}
        description="It stops getting notifications, and its delivery log is deleted. To stop it for a while, pause it instead."
        confirmLabel="Delete channel"
        onConfirm={async () => {
          await deleteChannel(projectId, channel.id);
          onDeleted();
        }}
      />
    </Card>
  );
}
