"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { useAuth } from "@/app/providers";
import { Logo } from "@/components/shell/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Sheet } from "@/components/ui/Sheet";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";
import { DocsSidebar } from "./DocsSidebar";
import { DocsSearch } from "./DocsSearch";
import type { DocSearchEntry } from "@/lib/docs/docs-search-index";

const GITHUB_URL = "https://github.com/samanx10/dreamer";

function GithubMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.690-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.260.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.170c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

function AuthLinks({ onNavigate, block = false }: { onNavigate?: () => void; block?: boolean }) {
  const { user, loading } = useAuth();
  if (!loading && user) {
    return (
      <ButtonLink href="/dashboard" variant="primary" size="sm" onClick={onNavigate} className={cn(block && "w-full")}>
        Dashboard
      </ButtonLink>
    );
  }
  // One admin per server, created at setup: there is no sign-up.
  return (
    <ButtonLink href="/login" variant="primary" size="sm" onClick={onNavigate} className={cn(block && "w-full")}>
      Sign in
    </ButtonLink>
  );
}

export function DocsHeader({ searchIndex }: { searchIndex: DocSearchEntry[] }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const close = () => setMobileNavOpen(false);

  return (
    <header className="sticky top-0 z-topbar border-b border-border bg-bg">
      <div className="mx-auto flex h-12 max-w-[1440px] items-center gap-3 px-4 md:px-6">
        <IconButton
          icon={Menu}
          label="Open docs navigation"
          className="-ml-1.5 md:hidden"
          onClick={() => setMobileNavOpen(true)}
        />
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/" className={cn("flex items-center gap-2 rounded-control", focusRing)}>
            <Logo />
            <span className="text-body-strong text-text">Dreamer</span>
          </Link>
          <span aria-hidden className="text-text-subtle">
            /
          </span>
          <Link
            href="/docs"
            className={cn("rounded-control text-body text-text-muted transition-colors hover:text-text", focusRing)}
          >
            Docs
          </Link>
        </div>

        <div className="ml-auto flex min-w-0 flex-1 justify-end md:justify-center">
          <div className="w-full max-w-[18rem] md:max-w-sm">
            <DocsSearch index={searchIndex} />
          </div>
        </div>

        <div className="hidden shrink-0 items-center gap-1.5 md:flex">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Dreamer on GitHub"
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-control text-text-subtle transition-colors duration-instant hover:bg-surface-hover hover:text-text",
              focusRing,
            )}
          >
            <GithubMark size={16} />
          </a>
          <AuthLinks />
        </div>
      </div>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen} title="Docs">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
            <DocsSidebar onNavigate={close} />
          </div>
          <div className="flex shrink-0 flex-col gap-2 border-t border-border p-3">
            <AuthLinks onNavigate={close} block />
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex h-8 items-center justify-center gap-2 rounded-control text-body text-text-muted hover:bg-surface-hover hover:text-text",
                focusRing,
              )}
            >
              <GithubMark size={14} />
              GitHub
            </a>
          </div>
        </div>
      </Sheet>
    </header>
  );
}
