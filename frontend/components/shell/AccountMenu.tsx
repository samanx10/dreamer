"use client";

import { BookOpen, ChevronsUpDown, LogOut, MessageSquare, Monitor, MonitorX, Moon, Sun, UserRound, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/app/providers";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Avatar } from "@/components/ui/Avatar";
import { Menu, MenuGroup, MenuHeader, MenuItem, MenuLinkItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from "@/components/ui/Menu";
import { focusRing } from "@/components/ui/styles";
import { buildFeedbackMailto, FEEDBACK_EMAIL } from "@/lib/feedback";
import { setThemePreference, THEME_OPTIONS, useThemePreference, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { DOCS_HREF } from "./nav-config";
import { useSignOut } from "./use-sign-out";

const THEME_ICONS: Record<ThemePreference, LucideIcon> = { dark: Moon, light: Sun, system: Monitor };

export function AccountMenu({ collapsed }: { collapsed: boolean }) {
  const { user } = useAuth();
  const { signOut, signOutAll } = useSignOut();
  const [confirmEverywhere, setConfirmEverywhere] = useState(false);
  const themePreference = useThemePreference();
  const displayName = user?.name || user?.email || "Account";

  return (
    <>
      <Menu
        side={collapsed ? "right" : "top"}
        align={collapsed ? "end" : "start"}
        className="w-60"
        triggerTooltip={{ content: displayName, side: "right", disabled: !collapsed }}
        trigger={
          <button
            type="button"
            aria-label={`Account menu for ${displayName}`}
            className={cn(
              "flex h-10 w-full min-w-0 items-center gap-2 rounded-control px-1.5 text-left transition-colors duration-instant hover:bg-surface-hover data-popup-open:bg-surface-hover",
              "collapsed:justify-center collapsed:px-0",
              focusRing,
            )}
          >
            <Avatar name={displayName} src={user?.avatarUrl} />
            <span className="flex min-w-0 flex-1 flex-col collapsed:sr-only">
              <span className="truncate text-body-strong text-text">{user?.name || "Account"}</span>
              {user?.email && <span className="truncate text-caption text-text-subtle">{user.email}</span>}
            </span>
            <ChevronsUpDown width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle collapsed:hidden" />
          </button>
        }
      >
        <MenuHeader>
          <p className="truncate text-body-strong text-text">{user?.name || "Signed in"}</p>
          {user?.email && <p className="truncate text-caption text-text-subtle">{user.email}</p>}
        </MenuHeader>
        <MenuSeparator />
        <MenuLinkItem href="/dashboard/account" icon={UserRound}>
          Account
        </MenuLinkItem>
        <MenuLinkItem href={DOCS_HREF} external icon={BookOpen}>
          Docs
        </MenuLinkItem>
        {FEEDBACK_EMAIL && (
          <MenuItem
            icon={MessageSquare}
            onClick={() => {
              // Page context is only known at click time.
              const href = buildFeedbackMailto({ url: window.location.href, userAgent: navigator.userAgent });
              if (href) window.location.href = href;
            }}
          >
            Feedback
          </MenuItem>
        )}
        <MenuSeparator />
        <MenuGroup label="Theme">
          <MenuRadioGroup value={themePreference} onValueChange={setThemePreference}>
            {THEME_OPTIONS.map((option) => (
              <MenuRadioItem key={option.value} value={option.value} icon={THEME_ICONS[option.value]}>
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem icon={LogOut} onClick={() => void signOut()}>
          Sign out
        </MenuItem>
        <MenuItem icon={MonitorX} onClick={() => setConfirmEverywhere(true)}>
          Sign out everywhere
        </MenuItem>
      </Menu>
      <AlertDialog
        open={confirmEverywhere}
        onOpenChange={setConfirmEverywhere}
        title="Sign out of every device?"
        description="All sessions end, including this one. You'll need to sign in again everywhere."
        confirmLabel="Sign out everywhere"
        onConfirm={signOutAll}
      />
    </>
  );
}
