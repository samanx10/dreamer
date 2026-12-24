"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { STATES, type StateId } from "@/lib/mascot/engine/states";
import { MONTAGES, type MontageId } from "@/lib/mascot/montages";
import { DEFAULT_MASCOT_NAME, MASCOT_NAME_MAX, setMascotName, useMascotName } from "@/lib/mascot/use-mascot-name";
import { cn } from "@/lib/utils";
import { Mascot } from "./Mascot";

const MONTAGE_IDS = Object.keys(MONTAGES) as MontageId[];
const SIZES = [16, 20, 24, 32, 48];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-8">
      <div>
        <h2 className="text-body-strong text-text">{title}</h2>
        {description && <p className="mt-1 text-text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function NameEditor() {
  const name = useMascotName();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? name;
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setMascotName(value);
        setDraft(null);
      }}
    >
      <TextField
        label="Name"
        hint={`Empty resets to ${DEFAULT_MASCOT_NAME}`}
        value={value}
        maxLength={MASCOT_NAME_MAX}
        onChange={(e) => setDraft(e.target.value)}
        className="w-56"
      />
      <Button type="submit" disabled={draft === null}>
        Rename
      </Button>
    </form>
  );
}

function ThemePanel({ theme }: { theme: "dark" | "light" }) {
  return (
    <div data-theme={theme} className="flex flex-1 items-center gap-6 rounded-card border border-border bg-bg p-6 text-text">
      <Mascot size={96} montage={MONTAGES.ambient} follow />
      <Mascot size={96} montage={MONTAGES.deployBuild} />
      <Mascot size={96} montage={MONTAGES.notify} />
      <span className="ml-auto text-text-muted capitalize">{theme}</span>
    </div>
  );
}

/** Dev-only: every state, every montage, both themes, the sizes Oppy will live at. */
export function MascotGallery() {
  const name = useMascotName();
  const [montageId, setMontageId] = useState<MontageId>("deployLive");
  const [playKey, setPlayKey] = useState(0);
  const [heroKey, setHeroKey] = useState(0);
  const [heroShowOff, setHeroShowOff] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-8 md:px-6">
      <PageHeader title={`${name}, the Dreamer mascot`} description="Dev-only gallery. Engine: bloub (MIT), re-coloured for Dreamer." />

      <div className="flex flex-col items-center gap-6 md:flex-row md:items-center md:gap-12">
        <button
          type="button"
          aria-label={`Play ${name}'s show-off montage`}
          className="rounded-card p-2"
          onClick={() => {
            setHeroShowOff(true);
            setHeroKey((k) => k + 1);
          }}
        >
          <Mascot
            size={220}
            montage={heroShowOff ? MONTAGES.showOff : MONTAGES.ambient}
            playKey={heroKey}
            onMontageEnd={() => setHeroShowOff(false)}
            follow
          />
        </button>
        <div className="flex flex-col gap-4">
          <p className="max-w-sm text-text-muted">
            Move the pointer: {name} watches it while resting. Click {name} for the show-off montage.
          </p>
          <NameEditor />
        </div>
      </div>

      <Section title="Montages" description="What Oppy plays for each situation. Looping ones repeat; the others settle on their rest state.">
        <div className="flex flex-col gap-6 md:flex-row">
          <div className="flex size-56 shrink-0 items-center justify-center rounded-card border border-border">
            <Mascot size={160} montage={MONTAGES[montageId]} playKey={playKey} />
          </div>
          <div className="flex flex-wrap content-start gap-2">
            {MONTAGE_IDS.map((id) => (
              <Button
                key={id}
                size="sm"
                variant={id === montageId ? "primary" : "secondary"}
                onClick={() => {
                  setMontageId(id);
                  setPlayKey((k) => k + 1);
                }}
              >
                {id}
                {MONTAGES[id].loop ? " ↻" : ""}
              </Button>
            ))}
          </div>
        </div>
      </Section>

      <Section title="States" description="Each engine state, looped. Only idle, wink, wide and notify wear the triangle; the rest are the animation.">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
          {STATES.map((s) => (
            <StateTile key={s.id} id={s.id} />
          ))}
        </div>
      </Section>

      <Section title="Sizes" description="Where Oppy lives: the sidebar logo is 24px.">
        <div className="flex items-end gap-6">
          {SIZES.map((px) => (
            <div key={px} className="flex flex-col items-center gap-2">
              <Mascot size={px} montage={MONTAGES.ambient} />
              <span className="text-text-subtle tabular-nums">{px}</span>
            </div>
          ))}
          <div className="ml-6 flex items-center gap-2 rounded-control border border-border px-3 py-2">
            <Mascot size={24} montage={MONTAGES.ambient} />
            <span className="text-body-strong">Dreamer</span>
          </div>
          <div className="flex items-center gap-2 rounded-control border border-border px-3 py-2">
            <Mascot size={24} frozen state="idle" />
            <span className="text-text-muted">frozen</span>
          </div>
        </div>
      </Section>

      <Section title="Themes" description="Body is the text colour; eyes show the surface behind; one blue for the dot and a ribbon.">
        <div className="flex flex-col gap-4 lg:flex-row">
          <ThemePanel theme="dark" />
          <ThemePanel theme="light" />
        </div>
      </Section>
    </div>
  );
}

function StateTile({ id }: { id: StateId }) {
  return (
    <div className={cn("flex flex-col items-center gap-2 rounded-card border border-border py-4")}>
      <Mascot size={88} state={id} />
      <span className="font-mono text-text-muted">{id}</span>
    </div>
  );
}
