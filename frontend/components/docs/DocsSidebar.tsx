"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Boxes,
  ChevronRight,
  FileCode2,
  FileText,
  FolderGit2,
  GitPullRequest,
  Globe,
  HardDrive,
  KeyRound,
  Laptop,
  Network,
  Rocket,
  ScanSearch,
  Server,
  SquareTerminal,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { docsGroups, docsManifest } from "@/lib/docs/docs-manifest";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

// Groups that default to collapsed once the viewport drops below this width.
const AUTO_COLLAPSE_GROUPS = ["Core Concepts"];
const AUTO_COLLAPSE_BREAKPOINT = 1024;

const ICONS: Record<string, LucideIcon> = {
  "": BookOpen,
  architecture: Boxes,
  auth: KeyRound,
  projects: FolderGit2,
  "framework-detection": ScanSearch,
  deployments: Rocket,
  "deployments/static": FileCode2,
  "deployments/dynamic": Server,
  "reverse-proxy": Network,
  "wildcard-domains": Globe,
  cli: SquareTerminal,
  "api-tokens": KeyRound,
  "api-reference": Webhook,
  "self-hosting": HardDrive,
  "local-setup": Laptop,
  contributing: GitPullRequest,
};

const itemClass = cn(
  "group/nav flex h-8 w-full min-w-0 items-center gap-2 rounded-control px-2 text-body text-text-muted",
  "transition-colors duration-instant hover:bg-surface-hover hover:text-text",
  "aria-[current=page]:bg-surface-hover aria-[current=page]:font-medium aria-[current=page]:text-text",
  focusRing,
);

export function DocsSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${AUTO_COLLAPSE_BREAKPOINT - 1}px)`);
    const apply = (matches: boolean) => {
      setCollapsed((prev) => {
        const next = { ...prev };
        for (const group of AUTO_COLLAPSE_GROUPS) {
          if (!(group in prev)) next[group] = matches;
        }
        return next;
      });
    };
    apply(mql.matches);
    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  const toggleGroup = (group: string) => {
    setCollapsed((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  return (
    <nav aria-label="Docs" className="flex flex-col gap-5">
      {docsGroups.map((group) => {
        const docs = docsManifest.filter((d) => d.group === group);
        const hasActive = docs.some((d) => pathname === (d.slug ? `/docs/${d.slug}` : "/docs"));
        // Never hide the page you are on.
        const isCollapsed = (collapsed[group] ?? false) && !hasActive;
        const listId = `docs-group-${group.toLowerCase().replace(/\W+/g, "-")}`;
        return (
          <div key={group}>
            <button
              type="button"
              onClick={() => toggleGroup(group)}
              aria-expanded={!isCollapsed}
              aria-controls={listId}
              className={cn(
                "group mb-1 flex h-7 w-full items-center justify-between rounded-control px-2 text-micro uppercase tracking-wider text-text-subtle transition-colors duration-instant hover:text-text-muted",
                focusRing,
              )}
            >
              {group}
              <ChevronRight
                width={12}
                height={12}
                strokeWidth={2}
                aria-hidden
                className={cn(
                  "transition-transform duration-fast motion-reduce:transition-none",
                  !isCollapsed && "rotate-90",
                )}
              />
            </button>
            {!isCollapsed && (
              <ul id={listId} className="flex flex-col gap-px">
                {docs.map((doc) => {
                  const href = doc.slug ? `/docs/${doc.slug}` : "/docs";
                  const isActive = pathname === href;
                  const Icon = ICONS[doc.slug] ?? FileText;
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={onNavigate}
                        aria-current={isActive ? "page" : undefined}
                        className={itemClass}
                      >
                        <Icon
                          width={16}
                          height={16}
                          strokeWidth={1.75}
                          aria-hidden
                          className="shrink-0 text-text-subtle transition-colors duration-instant group-hover/nav:text-text group-aria-[current=page]/nav:text-accent"
                        />
                        <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
