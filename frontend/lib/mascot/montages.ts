import { clampDuration, type Block } from "./engine/cycles";
import type { StateId } from "./engine/states";

/**
 * A montage is what Oppy plays for a situation: states in order, each held for
 * its block. `loop` replays it until something else takes over; otherwise Oppy
 * settles on `rest` when the last block ends.
 *
 * Durations go through clampDuration, so a block can never be shorter than the
 * time its state needs to resolve (the engine holds or cuts, never speeds up).
 */
export interface Montage {
  id: string;
  blocks: Block[];
  loop?: boolean;
  rest?: StateId;
}

const b = (state: StateId, seconds = 2): Block => ({ state, duration: clampDuration(state, seconds) });

const defs = {
  /**
   * Nothing to report: still. Only blinks and the gaze drift (both built into
   * idle). No random winks: motion in the corner of the eye pulls attention.
   */
  ambient: { blocks: [b("idle", 30)], loop: true },
  /** Hello again: once a day at most, when you come back after a while. */
  greet: { blocks: [b("wide", 1.8), b("wink", 1.6)] },
  /** Picked up by a drag: eyes wide until it's dropped. */
  lifted: { blocks: [b("wide", 60)], loop: true },
  /** Waiting on the server (fetching, searching, queued). */
  thinking: { blocks: [b("thinking", 2.6)], loop: true },
  /** Nothing happening: empty pages, long idle, offline. */
  sleep: { blocks: [b("sleep", 3)], loop: true },
  /** Small acknowledgement: copied, saved, theme switched. */
  wink: { blocks: [b("wink", 1.6)] },
  /** "Look here": something new appeared, the palette opened. */
  attention: { blocks: [b("wide", 1.8)] },
  /** Needs your action: unsaved changes, a warning. */
  exclaim: { blocks: [b("exclaim", 2)] },
  /** Something unread waits (failed deploy elsewhere). Holds the blue dot. */
  notify: { blocks: [b("notify", 2.2)], rest: "notify" },
  /** Deploy / Redeploy pressed: launch, then queued. */
  deployStart: { blocks: [b("play", 2.2), b("thinking", 2.6)] },
  /** Building and uploading: the container, then the rings, until it ends. */
  deployBuild: { blocks: [b("hexagon", 1.8), b("orbit", 3)], loop: true },
  /** Live: burst, fly off to the URL, come back. */
  deployLive: { blocks: [b("burst", 2.4), b("comet", 2.4), b("wink", 1.6)] },
  /** Failed: alarm, then keeps the blue dot until the deploy is opened. */
  deployFail: { blocks: [b("alert", 2.4), b("exclaim", 2), b("notify", 2.2)], rest: "notify" },
  /** Failed while you watch it: the page already shows it, so no blue dot to clear. */
  alarm: { blocks: [b("alert", 2.4), b("exclaim", 2)] },
  /** A project's first deploy went live: the egg hatches. Once per project. */
  hatch: { blocks: [b("egg", 1.4), b("burst", 2.4), b("wink", 1.6)] },
  /** Something being born: new project, first deploy pending. */
  egg: { blocks: [b("egg", 2.4)], loop: true },
  /** First deploy of a new project: the egg hatches. */
  firstDeploy: { blocks: [b("egg", 2), b("hexagon", 1.8), b("orbit", 3), b("burst", 2.4)] },
  /** Signed in: burst, then fly into the dashboard. */
  signIn: { blocks: [b("burst", 2.4), b("comet", 2.4)] },
  /** Wrong password and the like. */
  authError: { blocks: [b("alert", 2.4)] },
  /** Saving: a beat of thinking, then a wink. */
  save: { blocks: [b("thinking", 1.2), b("wink", 1.6)] },
  /** Refresh pressed: one lap of the rings. */
  refresh: { blocks: [b("orbit", 2.4)] },
  /** A slow answer: think once, without looping. */
  lookup: { blocks: [b("thinking", 2.6)] },
  /** Going somewhere: navigation, OAuth, promote, rollback, the void. */
  travel: { blocks: [b("comet", 2.4)] },
  /** Easter egg: everything bloub can do, in one go. */
  showOff: {
    blocks: [b("wide", 1.8), b("egg", 1.8), b("hexagon", 1.8), b("play", 2.2), b("orbit", 3), b("burst", 2.4), b("comet", 2.4)],
  },
} satisfies Record<string, Omit<Montage, "id">>;

export type MontageId = keyof typeof defs;

export const MONTAGES = Object.fromEntries(
  Object.entries(defs).map(([id, m]) => [id, { id, ...m }]),
) as Record<MontageId, Montage>;

/** A single state looped, for galleries and steady states. */
export function holdState(state: StateId, seconds = 3): Montage {
  return { id: `hold:${state}`, blocks: [b(state, seconds)], loop: true };
}
