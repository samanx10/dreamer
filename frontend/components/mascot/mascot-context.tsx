"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MONTAGES, type Montage, type MontageId } from "@/lib/mascot/montages";

/**
 * How much a request matters. A request below what's playing is dropped, so a
 * wink never cuts off a failed-deploy alarm. Ambient and sleep are 0.
 */
export const OPPY_PRIORITY = { ambient: 0, react: 1, status: 2, alarm: 3 } as const;
export type OppyPriority = (typeof OPPY_PRIORITY)[keyof typeof OPPY_PRIORITY];

/** Quiet spell before Oppy falls asleep. */
const SLEEP_AFTER_MS = 3 * 60 * 1000;
/** Small reactions are at least this far apart; status news and alarms always get through. */
const REACT_GAP_MS = 3000;
/** A printable key in a field within this window means "typing": stay quiet except for alarms. */
const TYPING_MS = 1500;
/** Away at least this long (and not greeted today) earns a hello. */
const GREET_AFTER_MS = 4 * 60 * 60 * 1000;
const GREET_DELAY_MS = 1200;

const SEEN_KEY = "dreamer:oppy-seen";
const GREETED_KEY = "dreamer:oppy-greeted";

interface Playing {
  montage: Montage;
  priority: OppyPriority;
  /** Bumped on every play, so the same montage twice replays. */
  key: number;
  /** The montage has finished and is holding its rest pose (the blue notify dot). */
  holding: boolean;
  /** This is the steady state (see setBase), not a reaction. */
  base?: boolean;
}

interface MascotContextValue {
  montage: Montage;
  playKey: number;
  /** Ask Oppy to play a montage. Dropped if something more important is playing. */
  play: (id: MontageId, priority?: OppyPriority) => void;
  /** Back to the steady state, e.g. once the failed deploy behind the blue dot was opened. */
  settle: () => void;
  /**
   * What Oppy settles on between reactions: a looping montage while real work
   * runs (a build), or null for ambient. Reactions play over it and return to it.
   */
  setBase: (id: MontageId | null) => void;
  /** The rendering Mascot reports the end of a non-looping montage here. */
  onMontageEnd: () => void;
}

const MascotContext = createContext<MascotContextValue | null>(null);

const AMBIENT: Playing = { montage: MONTAGES.ambient, priority: OPPY_PRIORITY.ambient, key: 0, holding: false };

const today = () => new Date().toISOString().slice(0, 10);

function store(key: string, value?: string): string | null {
  try {
    if (value === undefined) return window.localStorage.getItem(key);
    window.localStorage.setItem(key, value);
  } catch {
    // storage blocked
  }
  return null;
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest("[cmdk-root]")) return false; // the palette's own input isn't "typing in a form"
  return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

/**
 * The one director for the app's Oppy (the corner dock). Pages and events ask it
 * to play montages; it decides what wins, keeps reactions sparse, goes quiet
 * while you type, returns to ambient afterwards, sleeps when nobody's around and
 * says hello once a day.
 */
export function MascotProvider({ children }: { children: ReactNode }) {
  const [playing, setPlaying] = useState<Playing>(AMBIENT);
  const playingRef = useRef(playing);
  const lastReactAt = useRef(-Infinity);
  const lastTypedAt = useRef(-Infinity);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  const start = useCallback((montage: Montage, priority: OppyPriority) => {
    setPlaying((cur) => ({ montage, priority, key: cur.key + 1, holding: false }));
  }, []);

  const play = useCallback(
    (id: MontageId, priority: OppyPriority = OPPY_PRIORITY.react) => {
      const cur = playingRef.current;
      const now = performance.now();
      // The steady state (a build loop) yields to any reaction, then comes back.
      if (!cur.base && cur.priority > priority) return;
      // Repeats collapse: the same montage still playing isn't restarted.
      if (cur.montage.id === id && !cur.holding && cur.priority > OPPY_PRIORITY.ambient) return;
      if (priority <= OPPY_PRIORITY.react) {
        if (now - lastReactAt.current < REACT_GAP_MS) return;
        if (now - lastTypedAt.current < TYPING_MS) return;
        lastReactAt.current = now;
      } else if (priority < OPPY_PRIORITY.alarm && now - lastTypedAt.current < TYPING_MS) {
        // Status news while typing waits for nothing: it's dropped; the page shows it too.
        return;
      }
      start(MONTAGES[id], priority);
    },
    [start],
  );

  const baseRef = useRef<MontageId | null>(null);
  const steady = useCallback((key: number): Playing => {
    const id = baseRef.current;
    if (!id) return { ...AMBIENT, key };
    return { montage: MONTAGES[id], priority: OPPY_PRIORITY.status, key, holding: false, base: true };
  }, []);

  const settle = useCallback(() => {
    setPlaying((cur) => steady(cur.key + 1));
  }, [steady]);

  const setBase = useCallback(
    (id: MontageId | null) => {
      if (baseRef.current === id) return;
      baseRef.current = id;
      // Swap the steady state in place; a reaction or the blue dot finishes first.
      setPlaying((cur) => (cur.base || cur.priority === OPPY_PRIORITY.ambient ? steady(cur.key + 1) : cur));
    },
    [steady],
  );

  const onMontageEnd = useCallback(() => {
    setPlaying((cur) => {
      // Holding the blue dot means "something waits for you": keep it until settle().
      if (cur.montage.rest === "notify") return { ...cur, holding: true, priority: OPPY_PRIORITY.status };
      return steady(cur.key + 1);
    });
  }, [steady]);

  // Sleep after a quiet spell, wake with a glance; track typing; say hello after a long absence.
  useEffect(() => {
    let sleepTimer = 0;
    let greetTimer = 0;
    let asleep = false;

    const greetIfDue = () => {
      const seen = Number(store(SEEN_KEY) ?? 0);
      const due = Date.now() - seen > GREET_AFTER_MS && store(GREETED_KEY) !== today();
      store(SEEN_KEY, String(Date.now()));
      if (!due) return;
      window.clearTimeout(greetTimer);
      greetTimer = window.setTimeout(() => {
        if (playingRef.current.priority > OPPY_PRIORITY.ambient) return;
        store(GREETED_KEY, today());
        start(MONTAGES.greet, OPPY_PRIORITY.ambient);
      }, GREET_DELAY_MS);
    };

    const armSleep = () => {
      window.clearTimeout(sleepTimer);
      sleepTimer = window.setTimeout(() => {
        if (playingRef.current.priority > OPPY_PRIORITY.ambient) return;
        asleep = true;
        start(MONTAGES.sleep, OPPY_PRIORITY.ambient);
      }, SLEEP_AFTER_MS);
    };

    const onActivity = () => {
      if (asleep) {
        asleep = false;
        if (playingRef.current.montage.id === "sleep") start(MONTAGES.attention, OPPY_PRIORITY.ambient);
      }
      armSleep();
    };

    const onKey = (e: KeyboardEvent) => {
      // Enter submits: the typing is over, so a reaction to it is welcome.
      if (e.key === "Enter") lastTypedAt.current = -Infinity;
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && isEditable(e.target)) {
        lastTypedAt.current = performance.now();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") greetIfDue();
      else store(SEEN_KEY, String(Date.now()));
    };
    // "Last seen" stays fresh while the app is open, so a reload isn't an absence.
    const seenTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") store(SEEN_KEY, String(Date.now()));
    }, 60_000);

    // A click (Save, a button) also ends typing.
    const onPress = () => {
      lastTypedAt.current = -Infinity;
    };

    const events = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    window.addEventListener("pointerdown", onPress, { capture: true });
    window.addEventListener("keydown", onKey, { capture: true });
    document.addEventListener("visibilitychange", onVisibility);
    armSleep();
    greetIfDue();

    return () => {
      window.clearTimeout(sleepTimer);
      window.clearTimeout(greetTimer);
      window.clearInterval(seenTimer);
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("pointerdown", onPress, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [start]);

  const value = useMemo(
    () => ({ montage: playing.montage, playKey: playing.key, play, settle, setBase, onMontageEnd }),
    [playing.montage, playing.key, play, settle, setBase, onMontageEnd],
  );

  return <MascotContext.Provider value={value}>{children}</MascotContext.Provider>;
}

/** Oppy's director. Outside the app shell (auth, docs) it's a harmless no-op. */
export function useOppy(): Pick<MascotContextValue, "play" | "settle" | "setBase"> {
  return useContext(MascotContext) ?? NOOP;
}

const NOOP = { play: () => undefined, settle: () => undefined, setBase: () => undefined };

/** For the one Mascot that renders the director's montage. */
export function useOppyStage(): MascotContextValue | null {
  return useContext(MascotContext);
}
