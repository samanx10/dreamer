"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface ShellContextValue {
  /** Labels for dynamic breadcrumb segments, keyed by id (project name, deployment slug). */
  crumbLabels: Record<string, string>;
  setCrumbLabel: (key: string, label: string | undefined) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  actionsSlot: HTMLElement | null;
  setActionsSlot: (node: HTMLElement | null) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [crumbLabels, setCrumbLabels] = useState<Record<string, string>>({});
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);

  const setCrumbLabel = useCallback((key: string, label: string | undefined) => {
    setCrumbLabels((prev) => {
      if (prev[key] === label) return prev;
      const next = { ...prev };
      if (label === undefined) delete next[key];
      else next[key] = label;
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      crumbLabels,
      setCrumbLabel,
      paletteOpen,
      setPaletteOpen,
      shortcutsOpen,
      setShortcutsOpen,
      mobileNavOpen,
      setMobileNavOpen,
      actionsSlot,
      setActionsSlot,
    }),
    [crumbLabels, setCrumbLabel, paletteOpen, shortcutsOpen, mobileNavOpen, actionsSlot],
  );

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell() must be used inside the app shell");
  return ctx;
}

/**
 * Names a dynamic breadcrumb segment, e.g. useCrumbLabel(deploymentId, deployment?.slug).
 * Cleared again when the page unmounts.
 */
export function useCrumbLabel(key: string | undefined, label: string | undefined) {
  const { setCrumbLabel } = useShell();
  useEffect(() => {
    if (!key || !label) return;
    setCrumbLabel(key, label);
  }, [key, label, setCrumbLabel]);
}

/** Renders page actions into the top bar's actions slot. */
export function TopBarActions({ children }: { children: ReactNode }) {
  const { actionsSlot } = useShell();
  if (!actionsSlot) return null;
  return createPortal(children, actionsSlot);
}
