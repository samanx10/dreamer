import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { AuthShowcase } from "./AuthShowcase";

export interface AuthShellProps {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Under the form, e.g. how to reset a forgotten password. */
  footer?: ReactNode;
}

/**
 * Sign in and the one-time setup share this frame:
 * the form on the left, a live-looking product panel on the right (lg and up).
 * Always dark (see lib/theme-script.ts).
 */
export function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <main className="grid min-h-dvh bg-bg text-body text-text lg:grid-cols-[minmax(440px,1fr)_minmax(0,1.15fr)]">
      <div className="flex min-h-dvh flex-col px-6 sm:px-10">
        <header className="flex h-16 items-center">
          <Link href="/" className={cn("flex items-center gap-2 rounded-control", focusRing)}>
            <Image src="/logo-dark.svg" alt="" width={22} height={22} className="size-[22px]" priority />
            <span className="text-title-sm text-text">Dreamer</span>
          </Link>
        </header>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="flex w-full max-w-[360px] flex-col gap-7 motion-safe:animate-[fade-in_320ms_var(--ease-enter)_both]">
            <div className="flex flex-col gap-1.5">
              <h1 className="text-display text-text">{title}</h1>
              {description && <p className="text-lead text-text-muted">{description}</p>}
            </div>
            {children}
            {footer && <div className="text-body text-text-muted">{footer}</div>}
          </div>
        </div>

        <footer className="flex h-16 items-center gap-4 text-caption text-text-subtle">
          <span>© {new Date().getFullYear()} Dreamer</span>
          <Link href="/docs" className="rounded-chip hover:text-text">Docs</Link>
        </footer>
      </div>

      <AuthShowcase />
    </main>
  );
}

/** Text link in auth copy: accent, underlined on hover. */
export const authLink = cn("rounded-chip font-medium text-accent hover:text-accent-hover hover:underline underline-offset-2", focusRing);
