"use client";

import { useSyncExternalStore } from "react";

/**
 * Where Oppy sits and how it behaves, kept per browser. `t` is the position
 * along the edge, 0 to 1: top to bottom on the side edges, left to right on the
 * bottom edge. Stored as a fraction so a resized window keeps the same spot.
 * There's no top edge: the top bar lives there.
 */
export type DockEdge = "left" | "right" | "bottom";
export interface DockSpot {
  edge: DockEdge;
  t: number;
}
export interface OppyPrefs {
  spot: DockSpot;
  /** Shrunk into a tab peeking from its edge. */
  tucked: boolean;
  /** Still frames only, no animation. */
  still: boolean;
}

export const SPOTS = {
  bottomRight: { edge: "bottom", t: 1 },
  bottomLeft: { edge: "bottom", t: 0 },
  rightSide: { edge: "right", t: 0.5 },
  leftSide: { edge: "left", t: 0.5 },
} as const satisfies Record<string, DockSpot>;

export const DEFAULT_PREFS: OppyPrefs = { spot: SPOTS.bottomRight, tucked: false, still: false };

const KEY = "dreamer:oppy";
const EVENT = "dreamer:oppy";

const clamp01 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);
const isEdge = (v: unknown): v is DockEdge => v === "left" || v === "right" || v === "bottom";

function parse(raw: string | null): OppyPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const data = JSON.parse(raw) as Partial<OppyPrefs> & { spot?: Partial<DockSpot> };
    const spot = data.spot && isEdge(data.spot.edge) ? { edge: data.spot.edge, t: clamp01(data.spot.t) } : DEFAULT_PREFS.spot;
    return { spot, tucked: data.tucked === true, still: data.still === true };
  } catch {
    return DEFAULT_PREFS;
  }
}

// useSyncExternalStore needs the same object back while nothing changed.
let lastRaw: string | null | undefined;
let lastValue: OppyPrefs = DEFAULT_PREFS;

function read(): OppyPrefs {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    // storage blocked: defaults
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastValue = parse(raw);
  }
  return lastValue;
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useOppyPrefs(): OppyPrefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_PREFS);
}

export function setOppyPrefs(patch: Partial<OppyPrefs>) {
  const next = { ...read(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: nothing persists
  }
  window.dispatchEvent(new Event(EVENT));
}

export function sameSpot(a: DockSpot, b: DockSpot) {
  return a.edge === b.edge && Math.abs(a.t - b.t) < 0.02;
}

/** Oppy is low on the right, where toasts appear: they should stack above it. */
export function oppyInToastCorner(p: OppyPrefs) {
  if (p.tucked) return false;
  return (p.spot.edge === "bottom" && p.spot.t > 0.6) || (p.spot.edge === "right" && p.spot.t > 0.75);
}
