"use client";

import { useEffect } from "react";
import { notifyProjectsChanged } from "@/lib/projects-events";
import { openSocket } from "@/lib/socket";
import { useCoalesced } from "@/lib/use-coalesced";
import { notifyUserEvent, useUserEvents, type DeploymentChangedEvent } from "@/lib/user-events";

/**
 * The app's one per-user socket. It hears about every deployment change, however
 * the deployment was started (a git push, another tab), and passes it on through
 * lib/user-events. The API puts the socket in the user's room from its token,
 * so there is nothing to subscribe to.
 */
export function LiveUpdates() {
  const refreshProjects = useCoalesced(notifyProjectsChanged);
  useUserEvents(refreshProjects);

  useEffect(() => {
    const { socket, close } = openSocket();
    let missed = false;
    const lost = () => {
      missed = true;
    };
    socket.on("connect", () => {
      // The first connect right after the page loaded its data misses nothing.
      if (missed) notifyUserEvent({ type: "resync" });
      missed = false;
    });
    socket.on("disconnect", lost);
    socket.on("connect_error", lost);
    socket.on("deployment", (change: Omit<DeploymentChangedEvent, "type">) =>
      notifyUserEvent({ ...change, type: "deployment.changed" }),
    );
    return close;
  }, []);

  return null;
}
