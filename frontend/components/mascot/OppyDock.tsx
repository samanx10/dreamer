"use client";

import { animate, AnimatePresence, motion, useMotionValue } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Tooltip } from "@/components/ui/Tooltip";
import { focusRing } from "@/components/ui/styles";
import { useModKey } from "@/lib/keyboard";
import { MONTAGES, type Montage } from "@/lib/mascot/montages";
import { setOppyPrefs, useOppyPrefs, type DockSpot } from "@/lib/mascot/oppy-prefs";
import { useMascotName } from "@/lib/mascot/use-mascot-name";
import { cn } from "@/lib/utils";
import { Mascot, usePrefersReducedMotion } from "./Mascot";
import { useOppyStage } from "./mascot-context";

const MARGIN = 16;
/** Below the 48px top bar, so a side-docked Oppy never covers it. */
const TOP_MIN = 64;
/** How far out of the screen a tucked Oppy goes (fraction of its size). */
const TUCK = 0.62;
/** Mouse/pen must travel this far before a press becomes a drag (a click opens the palette). */
const DRAG_SLOP = 4;
/** Touch: hold this long to pick Oppy up; moving first cancels (that was a scroll or a swipe). */
const LONG_PRESS_MS = 250;
const TOUCH_SLOP = 8;
const SPRING = { type: "spring", stiffness: 520, damping: 38, mass: 0.9 } as const;
/** Set once the intro bubble was dismissed (or Oppy was used): it never shows again. */
const INTRO_KEY = "dreamer:oppy-intro";
const INTRO_DELAY_MS = 1500;

function introSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return true;
  }
}
function markIntroSeen() {
  try {
    window.localStorage.setItem(INTRO_KEY, "1");
  } catch {
    // storage blocked
  }
}

/* ------------------------------------------------------------ environment */

function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
const readViewport = () => `${window.innerWidth}x${window.innerHeight}`;

function useViewport(): { w: number; h: number } | null {
  const raw = useSyncExternalStore(subscribeResize, readViewport, () => null);
  if (!raw) return null;
  const [w, h] = raw.split("x").map(Number);
  return { w: w ?? 0, h: h ?? 0 };
}

const MOBILE_QUERY = "(max-width: 639px)";
function subscribeMobile(onChange: () => void) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Midnight to 5am: Oppy rests with a sleepy face. Re-checked every 10 minutes. */
function subscribeClock(onChange: () => void) {
  const id = window.setInterval(onChange, 10 * 60 * 1000);
  return () => window.clearInterval(id);
}
const readNight = () => new Date().getHours() < 5;

/* --------------------------------------------------------------- geometry */

function placeOf(spot: DockSpot, size: number, vw: number, vh: number, tucked: boolean) {
  const yRange = Math.max(0, vh - MARGIN - size - TOP_MIN);
  const xRange = Math.max(0, vw - 2 * MARGIN - size);
  const out = tucked ? size * TUCK : 0;
  switch (spot.edge) {
    case "left":
      return { x: MARGIN - out, y: TOP_MIN + spot.t * yRange };
    case "right":
      return { x: vw - MARGIN - size + out, y: TOP_MIN + spot.t * yRange };
    default:
      return { x: MARGIN + spot.t * xRange, y: vh - MARGIN - size + out };
  }
}

/** Nearest of the three edges to a free position, as a stored spot. */
function snapOf(x: number, y: number, size: number, vw: number, vh: number): DockSpot {
  const toLeft = x;
  const toRight = vw - x - size;
  const toBottom = vh - y - size;
  const yRange = Math.max(1, vh - MARGIN - size - TOP_MIN);
  const xRange = Math.max(1, vw - 2 * MARGIN - size);
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  if (toBottom <= toLeft && toBottom <= toRight) return { edge: "bottom", t: clamp01((x - MARGIN) / xRange) };
  return { edge: toLeft < toRight ? "left" : "right", t: clamp01((y - TOP_MIN) / yRange) };
}

/* ------------------------------------------------------------------- dock */

interface Press {
  id: number;
  touch: boolean;
  startX: number;
  startY: number;
  fromX: number;
  fromY: number;
  dragging: boolean;
  timer: number;
}

/**
 * Oppy's home in the app. Bottom-right by default; drag it to any side or the
 * bottom edge and it snaps there and remembers (per browser). A click opens the
 * command palette; tucked, a click brings it back. The button is the drawing's
 * body; the frame is larger with a negative margin because it leaves room for
 * the orbit rings.
 */
export function OppyDock() {
  const stage = useOppyStage();
  const { setPaletteOpen } = useShell();
  const name = useMascotName();
  const mod = useModKey();
  const prefs = useOppyPrefs();
  const viewport = useViewport();
  const mobile = useSyncExternalStore(subscribeMobile, () => window.matchMedia(MOBILE_QUERY).matches, () => false);
  const night = useSyncExternalStore(subscribeClock, readNight, () => false);
  const reducedMotion = usePrefersReducedMotion();

  const size = mobile ? 44 : 56;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const placed = useRef(false);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  /** A drag-only override (lifted, then a wink on drop); otherwise the director plays. */
  const [local, setLocal] = useState<{ montage: Montage; key: number } | null>(null);
  const [intro, setIntro] = useState(false);

  // First visit only: a short bubble saying what Oppy does and where its settings are.
  useEffect(() => {
    if (introSeen()) return;
    const t = window.setTimeout(() => setIntro(true), INTRO_DELAY_MS);
    return () => window.clearTimeout(t);
  }, []);

  function dismissIntro() {
    markIntroSeen();
    setIntro(false);
  }

  // Follow the stored spot (and window size). First placement jumps; later moves spring.
  useEffect(() => {
    if (!viewport || dragging) return;
    const target = placeOf(prefs.spot, size, viewport.w, viewport.h, prefs.tucked);
    if (!placed.current || reducedMotion) {
      x.set(target.x);
      y.set(target.y);
      placed.current = true;
      return;
    }
    const ax = animate(x, target.x, SPRING);
    const ay = animate(y, target.y, SPRING);
    return () => {
      ax.stop();
      ay.stop();
    };
  }, [viewport, prefs.spot, prefs.tucked, size, dragging, reducedMotion, x, y]);

  function beginDrag() {
    const p = press.current;
    if (!p || p.dragging) return;
    p.dragging = true;
    setDragging(true);
    setLocal((l) => ({ montage: MONTAGES.lifted, key: (l?.key ?? 0) + 1 }));
    if (p.touch) navigator.vibrate?.(8);
    if (intro) dismissIntro();
  }

  function onPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (prefs.tucked || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const touch = e.pointerType === "touch";
    press.current = {
      id: e.pointerId,
      touch,
      startX: e.clientX,
      startY: e.clientY,
      fromX: x.get(),
      fromY: y.get(),
      dragging: false,
      timer: touch ? window.setTimeout(beginDrag, LONG_PRESS_MS) : 0,
    };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId || !viewport) return;
    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    if (!p.dragging) {
      const dist = Math.hypot(dx, dy);
      if (p.touch) {
        if (dist > TOUCH_SLOP) {
          window.clearTimeout(p.timer);
          press.current = null;
        }
        return;
      }
      if (dist < DRAG_SLOP) return;
      beginDrag();
    }
    x.set(Math.min(viewport.w - size, Math.max(0, p.fromX + dx)));
    y.set(Math.min(viewport.h - size, Math.max(0, p.fromY + dy)));
  }

  function onPointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    window.clearTimeout(p.timer);
    press.current = null;
    if (!p.dragging || !viewport) return;
    suppressClick.current = true;
    const spot = snapOf(x.get(), y.get(), size, viewport.w, viewport.h);
    setOppyPrefs({ spot });
    setDragging(false);
    setLocal((l) => ({ montage: MONTAGES.wink, key: (l?.key ?? 0) + 1 }));
  }

  function onClick() {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (intro) dismissIntro();
    if (prefs.tucked) setOppyPrefs({ tucked: false });
    else setPaletteOpen(true);
  }

  if (!viewport) return null;

  const label = prefs.tucked ? `Bring ${name} back` : `${name}, open the command palette`;

  return (
    <motion.div className="fixed top-0 left-0 z-sidebar" style={{ x, y, width: size, height: size }}>
      <AnimatePresence>
        {intro && !prefs.tucked && !dragging && (
          <OppyIntro name={name} edge={prefs.spot.edge} rightHalf={prefs.spot.t > 0.5} onDismiss={dismissIntro} />
        )}
      </AnimatePresence>
      <Tooltip
        content={
          prefs.tucked ? (
            `Bring ${name} back`
          ) : (
            <span className="flex flex-col">
              <span>{name}: search or jump to</span>
              <span className="text-text-subtle">Drag to move · settings in Account</span>
            </span>
          )
        } shortcut={prefs.tucked ? undefined : [mod, "K"]} side={prefs.spot.edge === "left" ? "right" : "left"}>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(e) => press.current?.touch && e.preventDefault()}
          className={cn(
            "flex size-full touch-none items-center justify-center rounded-full select-none",
            dragging ? "cursor-grabbing" : "cursor-pointer",
            !dragging && "transition-transform duration-instant ease-enter hover:scale-105 active:scale-95 motion-reduce:transition-none",
            prefs.tucked && "opacity-80 hover:opacity-100",
            focusRing,
          )}
        >
          <Mascot
            size={Math.round(size * (80 / 56))}
            style={{ margin: -Math.round(size * (12 / 56)) }}
            paper="var(--bg)"
            montage={local?.montage ?? stage?.montage ?? MONTAGES.ambient}
            // Local overrides use negative keys so they never collide with the director's.
            playKey={local ? -local.key : (stage?.playKey ?? 0)}
            onMontageEnd={() => {
              if (local) setLocal(null);
              else stage?.onMontageEnd();
            }}
            expression={night ? "somnolent" : undefined}
            follow={!dragging}
          />
        </button>
      </Tooltip>
    </motion.div>
  );
}

/** The one-time hello: what Oppy is for, that it moves, and where to change it. */
function OppyIntro({
  name,
  edge,
  rightHalf,
  onDismiss,
}: {
  name: string;
  edge: DockSpot["edge"];
  rightHalf: boolean;
  onDismiss: () => void;
}) {
  const place =
    edge === "left"
      ? "left-full bottom-0 ml-3"
      : edge === "right"
        ? "right-full bottom-0 mr-3"
        : rightHalf
          ? "right-0 bottom-full mb-3"
          : "left-0 bottom-full mb-3";
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0, y: 6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 4, scale: 0.98 }}
      transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
      className={cn(
        "absolute w-64 rounded-card border border-border bg-surface-raised p-3 text-body text-text shadow-popover",
        place,
      )}
    >
      <p className="text-body-strong">Hi, I&apos;m {name}.</p>
      <p className="mt-1 text-text-muted">
        Click me to search or jump anywhere. Drag me to any edge, I&apos;ll stay there. I react to your deploys.
      </p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <Link href="/dashboard/account#mascot" onClick={onDismiss} className={cn("rounded-chip text-body-strong text-accent hover:underline", focusRing)}>
          Customize {name}
        </Link>
        <button type="button" onClick={onDismiss} className={cn("rounded-control px-2 py-1 text-text-muted hover:bg-surface-hover hover:text-text", focusRing)}>
          Got it
        </button>
      </div>
    </motion.div>
  );
}
