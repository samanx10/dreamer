"use client";

import { Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { RelativeTime } from "@/components/ui/RelativeTime";
import type { AuthSession } from "@/lib/auth";

const BROWSERS: [RegExp, string][] = [
  [/edg\//i, "Edge"],
  [/opr\/|opera/i, "Opera"],
  [/firefox|fxios/i, "Firefox"],
  [/chrome|crios/i, "Chrome"],
  [/safari/i, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iphone/i, "iPhone"],
  [/ipad/i, "iPad"],
  [/android/i, "Android"],
  [/cros/i, "ChromeOS"],
  [/macintosh|mac os x/i, "macOS"],
  [/windows/i, "Windows"],
  [/linux/i, "Linux"],
];

/** "Chrome on macOS" from a user agent. Simple on purpose; the full string is in the title. */
export function describeDevice(userAgent: string | null): { label: string; mobile: boolean } {
  if (!userAgent) return { label: "Unknown device", mobile: false };
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const mobile = /iphone|android.*mobile|mobile/i.test(userAgent);
  if (browser && system) return { label: `${browser} on ${system}`, mobile };
  return { label: browser ?? system ?? "Unknown browser", mobile };
}

export function SessionRow({ session, onRevoke }: { session: AuthSession; onRevoke: () => Promise<void> }) {
  const [revoking, setRevoking] = useState(false);
  const device = describeDevice(session.userAgent);
  const Icon = device.mobile ? Smartphone : Monitor;

  async function handleRevoke() {
    setRevoking(true);
    try {
      await onRevoke();
    } catch {
      // Reported by the mutation toast.
      setRevoking(false);
    }
  }

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-body-strong text-text" title={session.userAgent ?? undefined}>
            {device.label}
          </span>
          {session.isCurrent && <Badge tone="accent">This device</Badge>}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-caption text-text-subtle">
          <span className="font-mono">{session.ipAddress ?? "Unknown IP"}</span>
          <span aria-hidden>·</span>
          <RelativeTime date={session.lastUsedAt} prefix="Last active" />
        </div>
      </div>
      {!session.isCurrent && (
        <Button size="sm" loading={revoking} onClick={() => void handleRevoke()} className="shrink-0">
          Revoke
        </Button>
      )}
    </li>
  );
}
