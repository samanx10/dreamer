"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { BotEngine, type BotFrame, type Look } from "@/lib/mascot/engine/engine";
import { EXPRESSION_BY_ID } from "@/lib/mascot/engine/expressions";
import { clamp } from "@/lib/mascot/engine/math";
import { DEMI_VIEWBOX, RAYON } from "@/lib/mascot/engine/repere";
import { SHAPE_BY_ID } from "@/lib/mascot/engine/skins";
import { POSES, STATE_BY_ID, type StateId } from "@/lib/mascot/engine/states";
import { holdState, type Montage } from "@/lib/mascot/montages";
import { useOppyPrefs } from "@/lib/mascot/oppy-prefs";
import { useMascotName } from "@/lib/mascot/use-mascot-name";
import { cn } from "@/lib/utils";

/** Oppy's resting body. Only "base body" states (idle, wink, wide, notify) wear it. */
export const MASCOT_SHAPE = "triangle";
/** Dashboard blue: the notification dot and the one coloured ribbon. */
const BLUE = "#319cfc";

const R = RAYON;
const VB = DEMI_VIEWBOX;
/** Same frame cap as bloub: a tab coming back doesn't jump ahead. */
const MAX_DT = 0.064;
/** Pointer-follow angles, in degrees of head turn (bloub's gaze.ts values, no panel turn). */
const YAW_MAX = 16;
const PITCH_MAX = 13;
const PITCH = 10;
/** Head turned well away and up: "I'm not looking" (next to a secret). */
const LOOK_AWAY: Look = { yaw: -34, pitch: 20, mix: 1, spin: 0, wander: 0 };
/** States that run forever on their own; any other state replays from its start when repeated. */
const CONTINUOUS = new Set<StateId>(["idle", "thinking", "sleep"]);

/**
 * Enter a state. The engine ignores a change to the state it's already in, so a
 * repeated narrative state (orbit, burst, comet, wink...) would freeze on its end
 * pose: restart it instead. A cut is invisible there, the state is already showing.
 */
function enter(engine: BotEngine, id: StateId, now: number) {
  if (engine.state === id && !CONTINUOUS.has(id)) engine.reset(id, now);
  else engine.setState(id, now);
}

export interface MascotProps {
  /** Rendered width and height in px. */
  size?: number;
  /** A montage to play. Wins over `state`. */
  montage?: Montage;
  /** A single state, looped. Used when no montage is given. */
  state?: StateId;
  /** Change it to replay the same montage from the start. */
  playKey?: number;
  /** Called once when a non-looping montage reaches its last block's end. */
  onMontageEnd?: () => void;
  /** Eyes follow the pointer (only on resting-face states). */
  follow?: boolean;
  /** Turns away and keeps looking elsewhere, e.g. while a secret is on screen. Not together with `follow`. */
  lookAway?: boolean;
  /** Draw one still frame, no animation loop. Forced by prefers-reduced-motion and Still mode. */
  frozen?: boolean;
  /** Rest expression id from the engine (default: neutral). */
  expression?: string;
  /** Colour behind the eye holes. Must match what the mascot sits on. */
  paper?: string;
  /** Decorative by default; pass a label to expose it as an image. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const readReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}

/** Pointer target in the engine's terms: absolute yaw/pitch, drift off while the pointer moves. */
function followLook(nx: number, ny: number, hasPointer: boolean): Look {
  return { yaw: nx * YAW_MAX, pitch: PITCH - ny * PITCH_MAX, mix: 1, spin: 0, wander: hasPointer ? 0 : 1 };
}

/**
 * Ribbons (orbit, swoosh, comet) in Dreamer's colours: the first seed of each set
 * is blue, the rest are the current text colour at falling strengths. Engine ids
 * end with the seed index, prefixed by "a"/"b" during a cross-fade.
 */
function ribbonStops(id: string): { color: string; opacity: number }[] {
  const index = Number(/(\d+)$/.exec(id)?.[1] ?? 0);
  if (index === 0) {
    return [
      { color: BLUE, opacity: 0.55 },
      { color: BLUE, opacity: 1 },
      { color: BLUE, opacity: 0.7 },
    ];
  }
  const base = Math.max(0.22, 0.7 - index * 0.1);
  return [
    { color: "currentColor", opacity: base * 0.6 },
    { color: "currentColor", opacity: base },
    { color: "currentColor", opacity: base * 0.75 },
  ];
}

export function Mascot({
  size = 32,
  montage,
  state = "idle",
  playKey = 0,
  onMontageEnd,
  follow = false,
  lookAway = false,
  frozen = false,
  expression,
  paper = "var(--bg)",
  label,
  className,
  style,
}: MascotProps) {
  const reducedMotion = usePrefersReducedMotion();
  // Still mode (Account > Mascot, or the palette) freezes every Oppy, like reduced motion.
  const stillMode = useOppyPrefs().still;
  const still = frozen || reducedMotion || stillMode;
  const name = useMascotName();

  const active = useMemo(() => montage ?? holdState(state), [montage, state]);
  const firstState = active.blocks[0]?.state ?? "idle";

  const rawId = useId();
  const uid = useMemo(() => `oppy${rawId.replace(/[^a-zA-Z0-9]/g, "")}`, [rawId]);
  const maskId = `${uid}-mask`;

  const shapeRadii = SHAPE_BY_ID.get(MASCOT_SHAPE)?.radii ?? null;
  const expr = (expression && EXPRESSION_BY_ID.get(expression)) || null;

  // One engine per mounted mascot. It's mutable on purpose (setState/setLook are timed
  // commands); React only ever sees the frames it samples.
  const [engine] = useState(() => new BotEngine(R, firstState, shapeRadii, expr));

  const [frame, setFrame] = useState<BotFrame>(() => engine.sample(POSES[firstState]));

  const svgRef = useRef<SVGSVGElement | null>(null);
  const clock = useRef(0);
  const playback = useRef({ index: 0, start: 0, done: false });
  const onEndRef = useRef(onMontageEnd);
  useEffect(() => {
    onEndRef.current = onMontageEnd;
  }, [onMontageEnd]);
  const montageRef = useRef(active);

  // Expression changes glide instead of jumping.
  useEffect(() => {
    engine.setExpression(expr, clock.current);
  }, [engine, expr]);

  useEffect(() => {
    engine.setLook(lookAway ? LOOK_AWAY : null, clock.current);
  }, [engine, lookAway]);

  // (Re)start the montage when it changes or playKey bumps.
  useEffect(() => {
    montageRef.current = active;
    playback.current = { index: 0, start: clock.current, done: false };
    if (!still) enter(engine, active.blocks[0]?.state ?? "idle", clock.current);
  }, [engine, active, playKey, still]);

  // A still frame is pure: a throwaway engine sampled at the state's representative pose.
  const stillFrame = useMemo(() => {
    if (!still) return null;
    const posed = new BotEngine(R, firstState, shapeRadii, expr);
    if (lookAway) posed.setLook(LOOK_AWAY, -1);
    return posed.sample(POSES[firstState]);
  }, [still, firstState, shapeRadii, expr, lookAway]);
  const shown = stillFrame ?? frame;

  // The animation loop. Skips drawing while off-screen; rAF itself stops in hidden tabs.
  useEffect(() => {
    if (still) return;
    let raf = 0;
    let last = 0;
    let visible = true;
    let pointer: { x: number; y: number } | null = null;
    let aiming = false;

    const io = new IntersectionObserver(([entry]) => {
      const now = entry?.isIntersecting ?? true;
      // Draw at once when scrolled into view, not a stale frame from before.
      if (now && !visible) setFrame(engine.sample(clock.current));
      visible = now;
    });
    if (svgRef.current) io.observe(svgRef.current);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "touch") pointer = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      pointer = null;
    };
    if (follow) {
      window.addEventListener("pointermove", onMove);
      document.addEventListener("pointerleave", onLeave);
    }

    const advance = () => {
      const m = montageRef.current;
      const p = playback.current;
      if (p.done || m.blocks.length === 0) return;
      const block = m.blocks[p.index];
      if (!block || clock.current < p.start + block.duration) return;
      let next = p.index + 1;
      if (next >= m.blocks.length) {
        if (!m.loop) {
          p.done = true;
          engine.setState(m.rest ?? "idle", clock.current);
          onEndRef.current?.();
          return;
        }
        next = 0;
      }
      p.index = next;
      p.start = clock.current;
      const nextState = m.blocks[next]?.state;
      if (nextState) enter(engine, nextState, clock.current);
    };

    const aim = () => {
      // Only resting faces follow: elsewhere the gaze IS the animation.
      if (!STATE_BY_ID.get(engine.state)?.baseFace) {
        if (aiming) engine.setLook(null, clock.current);
        aiming = false;
        return;
      }
      const box = svgRef.current?.getBoundingClientRect();
      if (!box || box.width === 0 || box.height === 0) return;
      const nx = pointer ? clamp((pointer.x - (box.left + box.width / 2)) / Math.max(1, window.innerWidth / 2), -1, 1) : 0;
      const ny = pointer ? clamp((pointer.y - (box.top + box.height / 2)) / Math.max(1, window.innerHeight / 2), -1, 1) : 0;
      engine.setLook(followLook(nx, ny, pointer !== null), clock.current);
      aiming = true;
    };

    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min((ms - last) / 1000, MAX_DT) : 0;
      last = ms;
      clock.current += dt;
      advance();
      if (follow) aim();
      if (visible) setFrame(engine.sample(clock.current));
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      if (aiming) engine.setLook(null, clock.current);
    };
  }, [engine, still, follow]);

  return (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox={`${-VB} ${-VB} ${VB * 2} ${VB * 2}`}
      className={cn("shrink-0 overflow-visible text-text", className)}
      style={style}
      role={label ? "img" : undefined}
      aria-label={label ? label.replace("{name}", name) : undefined}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        {/* Eyes are holes cut in the body, so they clip at the silhouette on their own. */}
        <mask id={maskId} maskUnits="userSpaceOnUse" x={-VB} y={-VB} width={VB * 2} height={VB * 2}>
          <path d={shown.bodyPath} fill="#fff" />
          {shown.eyes.map((eye, i) => (
            <path key={i} d={eye.d} transform={eye.matrix} opacity={eye.alpha} fill="#000" />
          ))}
          {shown.notch && <circle cx={shown.notch.x} cy={shown.notch.y} r={shown.notch.r} fill="#000" />}
        </mask>
        {shown.arcs.map((arc) => (
          <linearGradient
            key={arc.id}
            id={`${uid}-${arc.id}`}
            gradientUnits="userSpaceOnUse"
            x1={arc.grad.x1}
            y1={arc.grad.y1}
            x2={arc.grad.x2}
            y2={arc.grad.y2}
          >
            {ribbonStops(arc.id).map((s, i, all) => (
              <stop key={i} offset={i / (all.length - 1)} style={{ stopColor: s.color, stopOpacity: s.opacity }} />
            ))}
          </linearGradient>
        ))}
      </defs>

      {/* Back half of the ribbons: drawn before the body, so it hides them. */}
      <g fill="none" strokeLinecap="round">
        {shown.arcs.map((arc) => (
          <path key={`b${arc.id}`} d={arc.back} stroke={`url(#${uid}-${arc.id})`} strokeWidth={arc.width} opacity={arc.opacity} />
        ))}
      </g>

      {shown.dotsBehind && <Dots frame={shown} />}

      <g opacity={shown.bodyAlpha}>
        {/* Opaque backing in the paper colour, so rings behind the body never show through the eyes. */}
        <path d={shown.bodyPath} style={{ fill: paper }} />
        <g mask={`url(#${maskId})`}>
          <rect x={-VB} y={-VB} width={VB * 2} height={VB * 2} fill="currentColor" />
        </g>
      </g>

      {!shown.dotsBehind && <Dots frame={shown} />}

      {shown.notif && <circle cx={shown.notif.x} cy={shown.notif.y} r={shown.notif.r} fill={BLUE} />}

      <g fill="none" strokeLinecap="round">
        {shown.arcs.map((arc) => (
          <path key={`f${arc.id}`} d={arc.front} stroke={`url(#${uid}-${arc.id})`} strokeWidth={arc.width} opacity={arc.opacity} />
        ))}
      </g>
    </svg>
  );
}

/** Dots and particles. Depth haze fades them toward the paper via opacity. */
function Dots({ frame }: { frame: BotFrame }) {
  return (
    <g fill="currentColor">
      {frame.dots.map((dot, i) => {
        const opacity = dot.opacity * (dot.depth ?? 1);
        return dot.d ? (
          <path key={i} d={dot.d} opacity={opacity} transform={`translate(${dot.x} ${dot.y}) rotate(${dot.rot ?? 0}) scale(${R})`} />
        ) : (
          <circle key={i} cx={dot.x} cy={dot.y} r={dot.r} opacity={opacity} />
        );
      })}
    </g>
  );
}
