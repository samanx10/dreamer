"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { StateId } from "@/lib/mascot/engine/states";
import { Mascot } from "./Mascot";

/** What the tab icon says. null = the normal Dreamer icon. */
export type FaviconSignal = "building" | "hatching" | "live" | "failed" | null;

const FRAME: Record<Exclude<FaviconSignal, null>, StateId> = {
  building: "hexagon",
  hatching: "egg",
  live: "burst",
  // The blue dot: something failed and waits for you.
  failed: "notify",
};

/** Same ink as public/logo-dark.svg on dark tab strips; near-black on light ones. */
const INK = { dark: "#fdfdfd", light: "#1b1b1f" };
const ID = "oppy-favicon";

function subscribeScheme(onChange: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const readDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

/**
 * The tab icon becomes a still frame of Oppy while a deploy runs, bursts for a
 * moment when it goes live, and keeps the blue dot while a failure is unread, so
 * a background tab still tells you how the build went. Otherwise the regular
 * icons from app/layout.tsx stay untouched (our <link> is removed).
 */
export function OppyFavicon({ signal }: { signal: FaviconSignal }) {
  const holder = useRef<HTMLSpanElement>(null);
  const dark = useSyncExternalStore(subscribeScheme, readDark, () => true);

  useEffect(() => {
    const remove = () => document.getElementById(ID)?.remove();
    if (!signal) {
      remove();
      return;
    }
    const svg = holder.current?.querySelector("svg");
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", "64");
    clone.setAttribute("height", "64");
    clone.removeAttribute("class");
    const markup = new XMLSerializer().serializeToString(clone).replaceAll("currentColor", dark ? INK.dark : INK.light);

    let link = document.getElementById(ID) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.id = ID;
      link.rel = "icon";
      link.type = "image/svg+xml";
    }
    link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    // Last icon in <head> wins.
    document.head.appendChild(link);
  }, [signal, dark]);

  useEffect(() => () => document.getElementById(ID)?.remove(), []);

  return (
    <span ref={holder} aria-hidden className="pointer-events-none fixed -left-[9999px] size-0 overflow-hidden">
      {signal && <Mascot frozen size={64} state={FRAME[signal]} paper="none" />}
    </span>
  );
}
