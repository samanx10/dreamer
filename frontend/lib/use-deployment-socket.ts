"use client";

import { useEffect, useRef, useState } from "react";
import type { DeploymentStatus, LogLine } from "./dashboard-types";
import { openSocket } from "./socket";

interface UseDeploymentSocketOptions {
  /** Skip connecting entirely if the deployment was already terminal on first load — no event will ever arrive. */
  enabled: boolean;
  onLog: (log: LogLine) => void;
  onStatus: (status: DeploymentStatus, url: string | null) => void;
  /** The room is joined, on the first connect and every reconnect. Fetch what was sent before that. */
  onSubscribed?: () => void;
}

/**
 * One socket per mounted log panel, joined to exactly one
 * `deployment:{id}` room — see api-server's src/realtime/socket.server.ts.
 * Mirrors the connect/subscribe pattern already proven out in
 * apps/frontend/app/demo/page.tsx, plus the access-token handshake that
 * page never needed (it predates auth entirely).
 */
export function useDeploymentSocket(deploymentId: string, { enabled, onLog, onStatus, onSubscribed }: UseDeploymentSocketOptions) {
  const [connected, setConnected] = useState(false);

  // Refs, not dependencies — this hook re-renders far less than the
  // deployment detail page does (every new log line is a state update on
  // the PAGE, not here). Reading the latest callback through a ref instead
  // of re-subscribing the whole socket on every render is what keeps this
  // hook's effect dependency array down to just [deploymentId, enabled].
  const onLogRef = useRef(onLog);
  const onStatusRef = useRef(onStatus);
  const onSubscribedRef = useRef(onSubscribed);

  useEffect(() => {
    onLogRef.current = onLog;
    onStatusRef.current = onStatus;
    onSubscribedRef.current = onSubscribed;
  });

  useEffect(() => {
    if (!enabled) return;

    const { socket, close } = openSocket();

    socket.on("connect", () => {
      setConnected(true);
      socket.emit("subscribe", deploymentId, () => onSubscribedRef.current?.());
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("log", (log: LogLine) => onLogRef.current(log));
    socket.on("status", (e: { status: DeploymentStatus; url: string | null }) => {
      onStatusRef.current(e.status, e.url);
    });

    return close;
  }, [deploymentId, enabled]);

  return { connected };
}
