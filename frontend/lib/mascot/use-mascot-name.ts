"use client";

import { useSyncExternalStore } from "react";

/** The mascot's name. "Oppy" until the user renames it (kept per browser for now). */
export const DEFAULT_MASCOT_NAME = "Oppy";
export const MASCOT_NAME_MAX = 20;

const KEY = "dreamer:mascot-name";
const EVENT = "dreamer:mascot-name";

function read(): string {
  try {
    const raw = window.localStorage.getItem(KEY)?.trim();
    return raw ? raw.slice(0, MASCOT_NAME_MAX) : DEFAULT_MASCOT_NAME;
  } catch {
    return DEFAULT_MASCOT_NAME;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useMascotName(): string {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_MASCOT_NAME);
}

/** Empty or whitespace resets to the default name. */
export function setMascotName(name: string) {
  const clean = name.trim().slice(0, MASCOT_NAME_MAX);
  try {
    if (!clean || clean === DEFAULT_MASCOT_NAME) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, clean);
  } catch {
    // storage blocked: the name simply doesn't persist
  }
  window.dispatchEvent(new Event(EVENT));
}
