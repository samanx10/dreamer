"use client";

import { useCommandState } from "cmdk";
import { useEffect, useState } from "react";
import { MONTAGES, type Montage } from "@/lib/mascot/montages";
import { Mascot } from "./Mascot";

/** Pause after the last keystroke before Oppy reacts to the results. */
const SETTLE_MS = 450;

/**
 * Oppy in place of the palette's search icon: wide eyes when the palette opens,
 * thinking while you type, then a glance if there are matches or sleep if none.
 * Must render inside cmdk's <Command> (it reads the filtered count).
 */
export function PaletteOppy({ search }: { search: string }) {
  const matches = useCommandState((s) => s.filtered.count);
  const [mood, setMood] = useState<{ montage: Montage; key: number }>({ montage: MONTAGES.attention, key: 0 });
  const [lastSearch, setLastSearch] = useState(search);

  // Typing: think right away (state adjusted during render, not in an effect).
  if (search !== lastSearch) {
    setLastSearch(search);
    if (search.trim()) setMood((m) => (m.montage.id === "thinking" ? m : { montage: MONTAGES.thinking, key: m.key + 1 }));
  }

  // Once typing stops: sleep on no results, otherwise back to watching.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setMood((m) => {
        const next = !search.trim() ? MONTAGES.ambient : matches === 0 ? MONTAGES.sleep : MONTAGES.attention;
        return m.montage.id === next.id ? m : { montage: next, key: m.key + 1 };
      });
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [search, matches]);

  return (
    <Mascot
      size={26}
      className="-m-[5px]"
      paper="var(--surface-raised)"
      montage={mood.montage}
      playKey={mood.key}
      onMontageEnd={() => setMood((m) => (m.montage.id === "attention" ? { montage: MONTAGES.ambient, key: m.key + 1 } : m))}
    />
  );
}
