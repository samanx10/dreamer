"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SectionSaveBar, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { MONTAGES, type Montage } from "@/lib/mascot/montages";
import { DEFAULT_PREFS, sameSpot, setOppyPrefs, useOppyPrefs } from "@/lib/mascot/oppy-prefs";
import { DEFAULT_MASCOT_NAME, MASCOT_NAME_MAX, setMascotName, useMascotName } from "@/lib/mascot/use-mascot-name";
import { Mascot } from "./Mascot";
import { useOppy } from "./mascot-context";

/** Account > Mascot: rename Oppy. Kept in this browser for now. */
export function MascotSettingsSection() {
  const name = useMascotName();
  const oppy = useOppy();
  const prefs = useOppyPrefs();
  const moved = !sameSpot(prefs.spot, DEFAULT_PREFS.spot);
  const anchor = useRef<HTMLDivElement>(null);

  // "Customize Oppy" links here (#mascot). The page renders after the session loads,
  // too late for the browser's own hash scroll, so do it once mounted.
  useEffect(() => {
    if (window.location.hash === "#mascot") anchor.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  const [draft, setDraft] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ montage: Montage; key: number }>({ montage: MONTAGES.ambient, key: 0 });

  const value = draft ?? name;
  const next = value.trim() || DEFAULT_MASCOT_NAME;
  const dirty = draft !== null && next !== name;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    setMascotName(value);
    setDraft(null);
    setPreview((p) => ({ montage: MONTAGES.deployLive, key: p.key + 1 }));
    oppy.play("wink");
  }

  return (
    <div id="mascot" ref={anchor} className="scroll-mt-16">
      <SettingsSection
        title="Mascot"
        description={
          <>
            {name} lives in the corner, reacts to what Dreamer is doing and opens the command palette. Name it, move
            it, or keep it quiet. Saved in this browser.
          </>
        }
        onSubmit={handleSubmit}
        footer={<SectionSaveBar dirty={dirty} saving={false} onDiscard={() => setDraft(null)} />}
      >
        <div className="flex items-end gap-4">
          <Mascot
            size={64}
            className="-m-2"
            paper="var(--bg)"
            montage={preview.montage}
            playKey={preview.key}
            onMontageEnd={() => setPreview((p) => ({ montage: MONTAGES.ambient, key: p.key + 1 }))}
            follow
          />
          <TextField
            label="Name"
            helper={`Up to ${MASCOT_NAME_MAX} characters. Leave empty for ${DEFAULT_MASCOT_NAME}. Saved in this browser.`}
            value={value}
            maxLength={MASCOT_NAME_MAX}
            placeholder={DEFAULT_MASCOT_NAME}
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1"
          />
        </div>
        <Switch
          label="Keep still"
          description="A picture instead of an animation. On automatically when your system asks for reduced motion."
          checked={prefs.still}
          onCheckedChange={(still) => setOppyPrefs({ still })}
        />
        <Switch
          label="Tuck away"
          description="Shrinks into a small tab peeking from its edge. Click the tab to bring it back."
          checked={prefs.tucked}
          onCheckedChange={(tucked) => setOppyPrefs({ tucked })}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-body text-text-muted">
          <span>Drag {name} to any side or the bottom edge; it stays where you leave it in this browser.</span>
          <Button size="sm" variant="ghost" disabled={!moved} onClick={() => setOppyPrefs({ spot: DEFAULT_PREFS.spot })}>
            Reset position
          </Button>
        </div>
      </SettingsSection>
    </div>
  );
}
