import type { Metadata } from "next";
import { DitherField } from "@/components/auth/DitherField";

export const metadata: Metadata = {
  // A step in a flow, not a page anyone searches for.
  robots: { index: false, follow: true },
  title: "Under Maintenance",
  description: "Dreamer is temporarily unavailable while we make improvements.",
};

export default function MaintenancePage() {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-bg text-text">
      <DitherField className="absolute inset-0 size-full opacity-70" />
      <main className="relative mx-auto flex min-h-dvh w-full max-w-4xl items-center justify-center px-6 py-16">
        <section className="w-full max-w-lg rounded-dialog border border-border bg-bg/85 px-8 py-10 text-center shadow-dialog backdrop-blur-md">
          <p className="font-mono text-micro uppercase tracking-[0.14em] text-text-subtle">
            Under maintenance
          </p>
          <h1 className="mt-4 text-[clamp(1.75rem,4vw,2.5rem)] font-semibold leading-[1.08] tracking-[-0.03em]">
            We&apos;re working on things.
          </h1>
          <p className="mx-auto mt-4 max-w-md text-pretty text-lead text-text-muted">
            Dreamer is unavailable for a little while as we make some improvements behind the scenes.
            Your projects and deployments are safe.
          </p>
          <p className="mt-6 inline-flex items-center gap-2 font-mono text-micro text-text-subtle">
            <span className="size-1.5 rounded-full bg-warning motion-safe:animate-pulse" aria-hidden="true" />
            Hang tight
          </p>
        </section>
      </main>
    </div>
  );
}
