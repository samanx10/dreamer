import { Hash, MessageSquare, Webhook, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { ChannelType, NotificationEventName } from "@/lib/notifications-api";

export interface ChannelMeta {
  label: string;
  icon: LucideIcon;
  /** Where to find the URL. */
  urlHelper: ReactNode;
  placeholder: string;
}

export const CHANNEL_META: Record<ChannelType, ChannelMeta> = {
  SLACK: {
    label: "Slack",
    icon: Hash,
    urlHelper: "In Slack, add the Incoming Webhooks app to a channel and copy its webhook URL.",
    placeholder: "https://hooks.slack.com/services/…",
  },
  DISCORD: {
    label: "Discord",
    icon: MessageSquare,
    urlHelper: "In Discord, open Channel settings, Integrations, Webhooks, and copy the webhook URL.",
    placeholder: "https://discord.com/api/webhooks/…",
  },
  WEBHOOK: {
    label: "Webhook",
    icon: Webhook,
    urlHelper: (
      <>
        Dreamer sends a signed JSON POST to this address. Private and local addresses are refused unless{" "}
        <code className="font-mono wrap-anywhere">NOTIFICATIONS_ALLOW_PRIVATE_TARGETS=true</code> is set on the API server.
      </>
    ),
    placeholder: "https://example.com/hooks/dreamer",
  },
};

export const CHANNEL_TYPES: ChannelType[] = ["SLACK", "DISCORD", "WEBHOOK"];

export const EVENT_LABELS: Record<NotificationEventName, string> = {
  "deployment.succeeded": "Deployment live",
  "deployment.failed": "Deployment failed",
  test: "Test",
};

export const WEBHOOK_DOCS_HREF = "/docs/notifications#verify-a-webhook";
