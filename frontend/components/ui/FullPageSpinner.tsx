"use client";

import { motion } from "framer-motion";

/**
 * Full-viewport loading state. Used anywhere a page has to wait on a
 * client-only signal (auth state, in this codebase) before it knows what
 * to render: RequireAuth while it finds out a user IS signed in, NotFound
 * and GuestOnly while they find out a user is NOT, and the "/" redirector.
 */
export function FullPageSpinner({ label = "Dreaming" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-bg"
    >
      <InfinityPath />
      <span className="text-body-strong text-text-muted">{label}</span>
    </div>
  );
}

const PATH =
  "M 15 15 C 15 5, 25 5, 30 15 C 35 25, 45 25, 45 15 C 45 5, 35 5, 30 15 C 25 25, 15 25, 15 15";

function InfinityPath() {
  return (
    <svg aria-hidden="true" className="h-6 w-12 overflow-visible" viewBox="0 0 60 30">
      <path d={PATH} className="fill-none stroke-border" strokeWidth="4" strokeLinecap="round" />
      <motion.path
        d={PATH}
        className="fill-none stroke-accent motion-reduce:hidden"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="100"
        animate={{ strokeDashoffset: [100, -100] }}
        transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
      />
    </svg>
  );
}
