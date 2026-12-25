import { useSyncExternalStore } from "react";

const NON_TEXT_INPUT_TYPES = new Set(["button", "checkbox", "radio", "range", "reset", "submit", "color", "file", "image"]);

/**
 * ⌘K / Ctrl+K. "repeat" is the same key held down: handled, so the browser
 * doesn't act on it, but it must not toggle again.
 */
export function readPaletteKey(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat">,
): "toggle" | "repeat" | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return null;
  return event.repeat ? "repeat" : "toggle";
}

/** Single-key shortcuts must not fire while the user is typing. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(target.type);
  const role = target.getAttribute("role");
  return role === "textbox" || role === "combobox" || role === "searchbox";
}

const OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/**
 * True when focus sits inside an open dialog, menu or listbox, where page
 * shortcuts should stay quiet. A Base UI popup that is closing keeps focus
 * until its exit animation ends; it carries `data-ending-style` or
 * `data-closed` by then and no longer counts.
 */
export function isInsideOverlay(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const overlay = target.closest(OVERLAY_SELECTOR);
  if (!overlay) return false;
  return !overlay.matches("[data-ending-style], [data-closed]");
}

function detectMac(): boolean {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

const noopSubscribe = () => () => {};

/** "⌘" on Apple platforms, "Ctrl" elsewhere. Renders "⌘" on the server, then corrects after hydration. */
export function useModKey(): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => (detectMac() ? "⌘" : "Ctrl"),
    () => "⌘",
  );
}
