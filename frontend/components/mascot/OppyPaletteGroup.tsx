"use client";

import { ArrowDownLeft, ArrowDownRight, ArrowLeftToLine, ArrowRightToLine, Eye, EyeOff, Pause, Play, RotateCcw } from "lucide-react";
import { PaletteGroup, PaletteItem } from "@/components/command/PaletteItem";
import { DEFAULT_PREFS, SPOTS, sameSpot, setOppyPrefs, useOppyPrefs, type DockSpot } from "@/lib/mascot/oppy-prefs";
import { useMascotName } from "@/lib/mascot/use-mascot-name";

const MOVES: { spot: DockSpot; label: string; icon: typeof ArrowDownRight; words: string[] }[] = [
  { spot: SPOTS.bottomRight, label: "bottom right", icon: ArrowDownRight, words: ["corner"] },
  { spot: SPOTS.bottomLeft, label: "bottom left", icon: ArrowDownLeft, words: ["corner"] },
  { spot: SPOTS.rightSide, label: "the right side", icon: ArrowRightToLine, words: ["edge"] },
  { spot: SPOTS.leftSide, label: "the left side", icon: ArrowLeftToLine, words: ["edge"] },
];

/** Palette commands to place, tuck, quiet and reset Oppy. `onDone` closes the palette. */
export function OppyPaletteGroup({ onDone }: { onDone: () => void }) {
  const name = useMascotName();
  const prefs = useOppyPrefs();
  const base = ["oppy", "mascot", name.toLowerCase()];
  const run = (patch: Parameters<typeof setOppyPrefs>[0]) => {
    setOppyPrefs(patch);
    onDone();
  };

  return (
    <PaletteGroup heading={name}>
      {MOVES.filter((m) => prefs.tucked || !sameSpot(m.spot, prefs.spot)).map((m) => (
        <PaletteItem
          key={m.label}
          value={`oppy:move:${m.label}`}
          keywords={[`Move ${name} to ${m.label}`, "move", "dock", ...m.words, ...base]}
          icon={m.icon}
          label={`Move ${name} to ${m.label}`}
          onSelect={() => run({ spot: m.spot, tucked: false })}
        />
      ))}
      {prefs.tucked ? (
        <PaletteItem
          value="oppy:untuck"
          keywords={[`Bring ${name} back`, "show", "untuck", ...base]}
          icon={Eye}
          label={`Bring ${name} back`}
          onSelect={() => run({ tucked: false })}
        />
      ) : (
        <PaletteItem
          value="oppy:tuck"
          keywords={[`Tuck ${name} away`, "hide", "minimize", ...base]}
          icon={EyeOff}
          label={`Tuck ${name} away`}
          detail="Peeks from the edge; click to bring back"
          onSelect={() => run({ tucked: true })}
        />
      )}
      {prefs.still ? (
        <PaletteItem
          value="oppy:animate"
          keywords={[`Let ${name} move again`, "animate", "motion", ...base]}
          icon={Play}
          label={`Let ${name} move again`}
          onSelect={() => run({ still: false })}
        />
      ) : (
        <PaletteItem
          value="oppy:still"
          keywords={[`Keep ${name} still`, "still", "calm", "stop animation", "reduce motion", ...base]}
          icon={Pause}
          label={`Keep ${name} still`}
          detail="No animation, just a picture"
          onSelect={() => run({ still: true })}
        />
      )}
      {(!sameSpot(prefs.spot, DEFAULT_PREFS.spot) || prefs.tucked) && (
        <PaletteItem
          value="oppy:reset"
          keywords={[`Reset ${name}`, "reset position", ...base]}
          icon={RotateCcw}
          label={`Reset ${name}'s position`}
          onSelect={() => run({ spot: DEFAULT_PREFS.spot, tucked: false })}
        />
      )}
    </PaletteGroup>
  );
}
