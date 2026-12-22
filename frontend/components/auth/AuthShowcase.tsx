"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { DitherField } from "./DitherField";

type Tone = "cmd" | "muted" | "ok" | "ready";

/** An illustrative build, labelled "Example" in the panel. Not real data. */
const LOG: { text: string; tone: Tone; at: string }[] = [
  { text: "Cloning github.com/acme/storefront (main, a41f9c2)", tone: "cmd", at: "0.0s" },
  { text: "Detected Next.js, using pnpm", tone: "muted", at: "1.2s" },
  { text: "pnpm install --frozen-lockfile", tone: "cmd", at: "1.4s" },
  { text: "added 412 packages in 6.1s", tone: "muted", at: "7.5s" },
  { text: "pnpm run build", tone: "cmd", at: "7.6s" },
  { text: "✓ Compiled successfully", tone: "ok", at: "19.8s" },
  { text: "✓ Generated 24 static pages", tone: "ok", at: "22.3s" },
  { text: "Uploading build output (3.2 MB)", tone: "muted", at: "23.0s" },
  { text: "● Ready  storefront.yourdomain.com", tone: "ready", at: "24.6s" },
];

const STEP_MS = 650;
const HOLD_MS = 4200;

const TONE: Record<Tone, string> = {
  cmd: "text-log-text",
  muted: "text-log-muted",
  ok: "text-log-success",
  ready: "text-log-success",
};

/** How many log lines are showing; loops, and shows them all under reduced motion. */
function useLogProgress() {
  const [shown, setShown] = useState(1);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) {
      const id = setTimeout(() => setShown(LOG.length), 0);
      return () => clearTimeout(id);
    }
    let timer: ReturnType<typeof setTimeout>;
    let count = 1;
    function tick() {
      if (document.hidden) {
        timer = setTimeout(tick, STEP_MS);
        return;
      }
      count = count >= LOG.length ? 1 : count + 1;
      setShown(count);
      timer = setTimeout(tick, count >= LOG.length ? HOLD_MS : STEP_MS + Math.random() * 400);
    }
    timer = setTimeout(tick, STEP_MS);
    return () => clearTimeout(timer);
  }, []);

  return shown;
}

function BuildLog() {
  const shown = useLogProgress();
  const ready = shown >= LOG.length;

  return (
    <div className="overflow-hidden rounded-card border border-log-border bg-log-bg/95 font-mono text-caption shadow-dialog backdrop-blur-sm">
      <div className="flex items-center gap-2 border-b border-log-border px-3 py-2">
        <span
          className={cn(
            "size-2 rounded-full transition-colors duration-base",
            ready ? "bg-log-success" : "bg-log-warn motion-safe:animate-pulse",
          )}
        />
        <span className="text-log-text">acme/storefront</span>
        <span className="text-log-muted">main</span>
        <span className="ml-auto rounded-chip border border-log-border px-1.5 text-micro text-log-muted">Example</span>
      </div>
      <ol className="flex h-[212px] flex-col gap-0.5 px-3 py-2.5">
        {LOG.slice(0, shown).map((line) => (
          <li
            key={line.text}
            className={cn(
              "grid grid-cols-[3.25rem_1fr] gap-2 motion-safe:animate-[fade-in_200ms_var(--ease-enter)_both]",
              TONE[line.tone],
              line.tone === "ready" && "font-medium",
            )}
          >
            <span className="text-right text-log-muted/70 tabular-nums">{line.at}</span>
            <span className="truncate">
              {line.tone === "cmd" && <span className="text-log-muted">$ </span>}
              {line.text}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The right half of the auth pages: a living backdrop with an example build on top. Decorative. */
export function AuthShowcase() {
  return (
    <aside
      aria-hidden
      className="relative hidden overflow-hidden border-l border-border bg-[radial-gradient(ellipse_at_70%_20%,oklch(0.68_0.17_250/0.12),transparent_60%)] lg:block"
    >
      <DitherField className="absolute inset-0 size-full" />

      <div className="relative flex h-full flex-col justify-between p-10 xl:p-14">
        <div className="flex max-w-md flex-col gap-3">
          <p className="font-mono text-caption text-text-muted">dreamer / deploy</p>
          <p className="text-[32px] leading-[38px] font-semibold tracking-[-0.02em] text-text [text-shadow:0_1px_24px_var(--bg)]">
            From a repository to a live URL, without touching a server.
          </p>
        </div>

        <div className="w-full max-w-[520px]">
          <BuildLog />
        </div>
      </div>
    </aside>
  );
}
