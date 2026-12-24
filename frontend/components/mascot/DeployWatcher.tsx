"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDeployment } from "@/lib/dashboard-api";
import type { DeploymentStatus } from "@/lib/dashboard-types";
import { onDeploymentEvent } from "@/lib/deployment-events";
import type { MontageId } from "@/lib/mascot/montages";
import { useRiders } from "@/lib/mascot/riders";
import { useProjects } from "@/lib/projects-context";
import { useDeploymentSocket } from "@/lib/use-deployment-socket";
import { OPPY_PRIORITY, useOppy } from "./mascot-context";
import { OppyFavicon, type FaviconSignal } from "./OppyFavicon";

/** A build Oppy is following: one it saw start in this tab, or one already running on load. */
interface Watch {
  projectId: string;
  status: DeploymentStatus;
  /** Which deploy of its project this is (1 = the first). */
  nth: number;
}

/** Steps of a build. WAKING is a sleeping app starting up, not a deploy, so it isn't followed. */
const BUILD_STEPS: DeploymentStatus[] = ["QUEUED", "LAUNCHING", "BUILDING", "UPLOADING", "STARTING"];
const QUEUED: DeploymentStatus[] = ["QUEUED", "LAUNCHING"];
const LIVE: DeploymentStatus[] = ["RUNNING", "READY"];
const FAILED: DeploymentStatus[] = ["FAILED", "ERROR"];

/** The socket is the source; this re-check only catches a transition lost before the subscribe or in a reconnect. */
const RECHECK_MS = 20_000;
/** How long the tab icon shows the burst after a deploy goes live. */
const LIVE_FLASH_MS = 6000;

const FIRSTS_KEY = "dreamer:oppy-firsts";
type Firsts = { hatched: string[]; tenth: string[] };

/** Each first is celebrated once per project, ever (in this browser). */
function claimFirst(kind: keyof Firsts, projectId: string): boolean {
  try {
    const raw = window.localStorage.getItem(FIRSTS_KEY);
    const firsts: Firsts = { hatched: [], tenth: [], ...(raw ? (JSON.parse(raw) as Partial<Firsts>) : {}) };
    if (firsts[kind].includes(projectId)) return false;
    firsts[kind] = [...firsts[kind], projectId].slice(-200);
    window.localStorage.setItem(FIRSTS_KEY, JSON.stringify(firsts));
    return true;
  } catch {
    return false;
  }
}

/**
 * Oppy's ears for deploys. Follows every build the user started in this tab
 * (and any already running when the app loads) over its deployment socket, and
 * turns real status changes into the corner Oppy's montages:
 *
 *   queued -> thinking, building -> hexagon + rings (looping, it's real work),
 *   live -> burst + comet (a project's first deploy hatches an egg instead),
 *   failed -> alarm, then the blue dot until that deployment is opened.
 *
 * While a deployment's own page shows its timeline rider, the corner stays calm
 * for that build and only reports the outcome. The tab icon mirrors all of it.
 */
export function DeployWatcher() {
  const { projects, findProject } = useProjects();
  const { play, settle, setBase } = useOppy();
  const pathname = usePathname();
  const riders = useRiders();

  const [watches, setWatches] = useState<Record<string, Watch>>({});
  /** Failed deployments not opened yet: they keep the blue dot. */
  const [unseen, setUnseen] = useState<string[]>([]);
  const [liveFlash, setLiveFlash] = useState(false);

  const findRef = useRef(findProject);
  const pathRef = useRef(pathname);
  useEffect(() => {
    findRef.current = findProject;
    pathRef.current = pathname;
  });

  // The ref is the truth (event handlers read it synchronously); state mirrors it for rendering.
  const watchesRef = useRef<Record<string, Watch>>({});
  const commit = useCallback((next: Record<string, Watch>) => {
    watchesRef.current = next;
    setWatches(next);
  }, []);
  const unwatch = useCallback(
    (id: string) => {
      if (!watchesRef.current[id]) return;
      const next = { ...watchesRef.current };
      delete next[id];
      commit(next);
    },
    [commit],
  );

  const watch = useCallback(
    (id: string, projectId: string, status: DeploymentStatus, nth: number) => {
      if (watchesRef.current[id]) return;
      commit({ ...watchesRef.current, [id]: { projectId, status, nth } });
    },
    [commit],
  );

  // Builds already running when the app loads (or after the list refreshes).
  useEffect(() => {
    for (const project of projects ?? []) {
      const latest = project.latestDeployment;
      if (latest && BUILD_STEPS.includes(latest.status)) watch(latest.id, project.id, latest.status, project.deploymentCount);
    }
  }, [projects, watch]);

  // Builds started here, and the other deploy actions.
  useEffect(
    () =>
      onDeploymentEvent((event) => {
        const { deployment } = event;
        if (event.kind === "started" || (event.kind === "rolledBack" && event.mode === "rebuild")) {
          const project = findRef.current(deployment.projectId);
          // Not in the list yet: the wizard just created it, so this is its first deploy.
          const nth = (project?.deploymentCount ?? 0) + 1;
          watch(deployment.id, deployment.projectId, deployment.status, nth);
          play("deployStart", OPPY_PRIORITY.status);
        } else if (event.kind === "rolledBack" || event.kind === "promoted") {
          play("travel", OPPY_PRIORITY.status);
        } else if (event.kind === "stopped") {
          unwatch(deployment.id);
        }
      }),
    [play, watch, unwatch],
  );

  const onStatus = useCallback(
    (id: string, status: DeploymentStatus) => {
      const w = watchesRef.current[id];
      if (!w || w.status === status) return;
      if (BUILD_STEPS.includes(status)) {
        commit({ ...watchesRef.current, [id]: { ...w, status } });
        return;
      }
      unwatch(id);
      if (LIVE.includes(status)) {
        if (w.nth <= 1 && claimFirst("hatched", w.projectId)) play("hatch", OPPY_PRIORITY.status);
        else if (w.nth === 10 && claimFirst("tenth", w.projectId)) play("showOff", OPPY_PRIORITY.status);
        else play("deployLive", OPPY_PRIORITY.status);
        setLiveFlash(true);
      } else if (FAILED.includes(status)) {
        if (pathRef.current.includes(id)) {
          // You're looking at it: the page says it already, no dot to clear.
          play("alarm", OPPY_PRIORITY.alarm);
        } else {
          setUnseen((u) => (u.includes(id) ? u : [...u, id]));
          play("deployFail", OPPY_PRIORITY.alarm);
        }
      }
      // CANCELLED / STOPPED / SLEEPING: nothing to celebrate or mourn; the base just updates.
    },
    [commit, unwatch, play],
  );

  useEffect(() => {
    if (!liveFlash) return;
    const t = window.setTimeout(() => setLiveFlash(false), LIVE_FLASH_MS);
    return () => window.clearTimeout(t);
  }, [liveFlash]);

  // Opening a failed deployment clears its dot.
  useEffect(() => {
    if (unseen.length === 0) return;
    const opened = unseen.filter((id) => pathname.includes(id));
    if (opened.length === 0) return;
    const left = unseen.filter((id) => !opened.includes(id));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to navigation, not to our own state
    setUnseen(left);
    if (left.length === 0) settle();
  }, [pathname, unseen, settle]);

  // The steady state. An unread failure wins (it needs you), so Oppy always comes
  // back to the blue dot after other news. Then: real work loops, a first deploy is
  // an egg, queued is thinking.
  const base = useMemo((): MontageId | null => {
    if (unseen.length > 0) return "notify";
    const busy = Object.entries(watches).filter(([id]) => !riders.has(id));
    if (busy.length === 0) return null;
    if (busy.some(([, w]) => w.nth <= 1)) return "egg";
    if (busy.some(([, w]) => !QUEUED.includes(w.status))) return "deployBuild";
    return "thinking";
  }, [watches, riders, unseen]);

  useEffect(() => {
    setBase(base);
  }, [base, setBase]);
  useEffect(() => () => setBase(null), [setBase]);

  const anyBuilding = Object.keys(watches).length > 0;
  const firstBuilding = Object.values(watches).some((w) => w.nth <= 1);
  const signal: FaviconSignal = unseen.length > 0 ? "failed" : liveFlash ? "live" : anyBuilding ? (firstBuilding ? "hatching" : "building") : null;

  return (
    <>
      {Object.keys(watches).map((id) => (
        <WatchSocket key={id} deploymentId={id} onStatus={onStatus} />
      ))}
      <OppyFavicon signal={signal} />
    </>
  );
}

function noop() {}

/** One followed deployment: its socket room, plus a slow re-check in case an event was missed. */
function WatchSocket({ deploymentId, onStatus }: { deploymentId: string; onStatus: (id: string, status: DeploymentStatus) => void }) {
  const handleStatus = useCallback((status: DeploymentStatus) => onStatus(deploymentId, status), [deploymentId, onStatus]);
  useDeploymentSocket(deploymentId, { enabled: true, onLog: noop, onStatus: handleStatus });

  useEffect(() => {
    let cancelled = false;
    const check = () => {
      getDeployment(deploymentId)
        .then((d) => {
          if (!cancelled) handleStatus(d.status);
        })
        .catch(() => {
          // The socket or the next check catches up.
        });
    };
    const first = window.setTimeout(check, 1500);
    const every = window.setInterval(check, RECHECK_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [deploymentId, handleStatus]);

  return null;
}
