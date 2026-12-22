import { PROJECT_SECTIONS } from "@/components/shell/nav-config";

export interface ShortcutEntry {
  keys: string[];
  sequence?: boolean;
  label: string;
}

export interface ShortcutSection {
  title: string;
  entries: ShortcutEntry[];
}

/** Listed in the "?" sheet. Keep in sync with use-global-shortcuts.ts. */
export function getShortcutSections(modKey: string): ShortcutSection[] {
  return [
    {
      title: "General",
      entries: [
        { keys: [modKey, "K"], label: "Open command palette" },
        { keys: ["/"], label: "Open command palette" },
        { keys: ["?"], label: "Show keyboard shortcuts" },
        { keys: [modKey, "B"], label: "Collapse or expand the sidebar" },
        { keys: ["N"], label: "New project" },
        { keys: ["Esc"], label: "Close a dialog, menu or palette" },
      ],
    },
    {
      title: "Go to",
      entries: [
        { keys: ["G", "P"], sequence: true, label: "Projects" },
        ...PROJECT_SECTIONS.filter((s) => s.shortcut).map((s) => ({
          keys: ["G", s.shortcut as string],
          sequence: true,
          label: `${s.label} (in a project)`,
        })),
      ],
    },
    {
      title: "Command palette",
      entries: [
        { keys: ["↑", "↓"], label: "Move between results" },
        { keys: ["↵"], label: "Run the highlighted result" },
      ],
    },
  ];
}
