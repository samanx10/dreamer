"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Check } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Shortcut } from "./Kbd";
import { Tooltip } from "./Tooltip";
import { listItem, popupMotion, popupSurface } from "./styles";

export interface MenuProps {
  /** A Button or IconButton; it receives the open state as data-popup-open. */
  trigger: ReactElement;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Tooltip on a plain trigger (IconButton brings its own). */
  triggerTooltip?: { content: ReactNode; side?: "top" | "right" | "bottom" | "left"; disabled?: boolean };
  className?: string;
}

/** Base UI Menu: arrow keys, typeahead, Esc and outside-click close, focus returns to the trigger. */
export function Menu({ trigger, children, side = "bottom", align = "end", open, onOpenChange, triggerTooltip, className }: MenuProps) {
  const menuTrigger = <BaseMenu.Trigger render={trigger} />;
  return (
    <BaseMenu.Root open={open} onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}>
      {triggerTooltip ? (
        <Tooltip content={triggerTooltip.content} side={triggerTooltip.side} disabled={triggerTooltip.disabled}>
          {menuTrigger}
        </Tooltip>
      ) : (
        menuTrigger
      )}
      <BaseMenu.Portal>
        <BaseMenu.Positioner side={side} align={align} sideOffset={4} className="z-popover">
          <BaseMenu.Popup
            className={cn(popupSurface, popupMotion, "max-h-(--available-height) min-w-48 overflow-y-auto p-1 outline-hidden", className)}
          >
            {children}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

interface ItemContentProps {
  icon?: LucideIcon;
  /** Rendered next to the label, e.g. a StatusLight. */
  leading?: ReactNode;
  shortcut?: string[];
  shortcutSequence?: boolean;
  /** Right-aligned secondary text (slug, count). */
  hint?: ReactNode;
  children: ReactNode;
}

function ItemContent({ icon: Icon, leading, shortcut, shortcutSequence, hint, children }: ItemContentProps) {
  return (
    <>
      {Icon && <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />}
      {leading}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="shrink-0 truncate text-caption text-text-subtle">{hint}</span>}
      {shortcut && <Shortcut keys={shortcut} sequence={shortcutSequence} className="ml-2" />}
    </>
  );
}

export interface MenuItemProps extends ItemContentProps {
  onClick?: () => void;
  disabled?: boolean;
  /** Destructive actions read in the danger colour. */
  tone?: "default" | "danger";
  closeOnClick?: boolean;
  className?: string;
}

export function MenuItem({ onClick, disabled, tone = "default", closeOnClick = true, className, ...content }: MenuItemProps) {
  return (
    <BaseMenu.Item
      onClick={onClick}
      disabled={disabled}
      closeOnClick={closeOnClick}
      className={cn(listItem, tone === "danger" && "text-danger", className)}
    >
      <ItemContent {...content} />
    </BaseMenu.Item>
  );
}

export interface MenuLinkItemProps extends ItemContentProps {
  href: string;
  /** Opens in a new tab as a plain <a>. */
  external?: boolean;
  current?: boolean;
  className?: string;
}

/** A real link inside a menu, so Cmd-click and middle-click work. */
export function MenuLinkItem({ href, external = false, current = false, className, ...content }: MenuLinkItemProps) {
  const render = external ? (
    <a href={href} target="_blank" rel="noreferrer" />
  ) : (
    <Link href={href} aria-current={current ? "page" : undefined} />
  );
  return (
    <BaseMenu.LinkItem
      closeOnClick
      render={render}
      className={cn(listItem, "aria-[current=page]:bg-accent-subtle", className)}
    >
      <ItemContent {...content} />
    </BaseMenu.LinkItem>
  );
}

export function MenuSeparator() {
  return <BaseMenu.Separator className="-mx-1 my-1 h-px bg-border" />;
}

/** A labelled group of items. */
export function MenuGroup({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <BaseMenu.Group>
      <BaseMenu.GroupLabel className="px-2 pb-1 pt-1.5 text-caption text-text-subtle">{label}</BaseMenu.GroupLabel>
      {children}
    </BaseMenu.Group>
  );
}

/** Non-interactive header row, e.g. the signed-in user in the account menu. */
export function MenuHeader({ children }: { children: ReactNode }) {
  return <div className="px-2 py-1.5">{children}</div>;
}

export function MenuRadioGroup<T extends string>({
  value,
  onValueChange,
  children,
}: {
  value: T;
  onValueChange: (value: T) => void;
  children: ReactNode;
}) {
  return (
    <BaseMenu.RadioGroup value={value} onValueChange={(next) => onValueChange(next as T)}>
      {children}
    </BaseMenu.RadioGroup>
  );
}

export function MenuRadioItem({
  value,
  icon: Icon,
  children,
}: {
  value: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <BaseMenu.RadioItem value={value} closeOnClick className={cn(listItem, "pr-8 relative")}>
      {Icon && <Icon width={16} height={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />}
      <span className="flex-1">{children}</span>
      <BaseMenu.RadioItemIndicator className="absolute right-2 text-accent">
        <Check width={14} height={14} strokeWidth={2} aria-hidden />
      </BaseMenu.RadioItemIndicator>
    </BaseMenu.RadioItem>
  );
}
