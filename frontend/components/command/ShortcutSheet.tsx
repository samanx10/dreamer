"use client";

import { Dialog } from "@/components/ui/Dialog";
import { Shortcut } from "@/components/ui/Kbd";
import { useShell } from "@/components/shell/shell-context";
import { useModKey } from "@/lib/keyboard";
import { getShortcutSections } from "./shortcuts";

/** "?" opens this list of every shortcut. */
export function ShortcutSheet() {
  const { shortcutsOpen, setShortcutsOpen } = useShell();
  const mod = useModKey();

  return (
    <Dialog
      open={shortcutsOpen}
      onOpenChange={setShortcutsOpen}
      title="Keyboard shortcuts"
      description="Single keys work anywhere except while typing in a field."
    >
      <div className="flex flex-col gap-5">
        {getShortcutSections(mod).map((section) => (
          <section key={section.title} className="flex flex-col gap-1">
            <h3 className="text-caption text-text-subtle">{section.title}</h3>
            <ul className="flex flex-col">
              {section.entries.map((entry) => (
                <li
                  key={`${entry.label}-${entry.keys.join("")}`}
                  className="flex h-8 items-center justify-between gap-4 border-b border-border text-body text-text last:border-b-0"
                >
                  <span>{entry.label}</span>
                  <Shortcut keys={entry.keys} sequence={entry.sequence} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
