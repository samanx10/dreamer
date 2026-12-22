/** Shared class recipes for primitives. Tokens only (see docs/playbook/design-system.md). */

/** 2px accent outline with 2px offset, keyboard focus only. */
export const focusRing =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Same ring, drawn inside the element (rows and items that touch a container edge). */
export const focusRingInset =
  "outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

/** Menus, popovers, select lists, tooltips. */
export const popupSurface = "rounded-card border border-border bg-surface-raised text-text shadow-popover";

/** Scale 0.97 to 1 plus fade from the trigger; opacity only under reduced motion. */
export const popupMotion =
  "origin-(--transform-origin) transition-[opacity,scale] duration-fast ease-enter data-ending-style:duration-fast-out data-ending-style:ease-exit data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:scale-97 motion-safe:data-ending-style:scale-97 motion-reduce:duration-instant";

/** Dialog / palette: fade plus 4px rise. */
export const dialogMotion =
  "transition-[opacity,translate] duration-base ease-enter data-ending-style:duration-base-out data-ending-style:ease-exit data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:data-starting-style:translate-y-1 motion-safe:data-ending-style:translate-y-1 motion-reduce:duration-instant";

export const backdropMotion =
  "transition-opacity duration-base ease-enter data-ending-style:duration-base-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:duration-instant";

/** A row inside a menu, select or palette. */
export const listItem =
  "flex h-8 cursor-default select-none items-center gap-2 rounded-control px-2 text-body text-text outline-hidden data-highlighted:bg-surface-hover data-disabled:cursor-not-allowed data-disabled:text-text-subtle";

/**
 * Text fields and select triggers: transparent, a 2px --border-input outline
 * (a fill reads as disabled). Disabled is a lighter border and subtle text.
 */
export const fieldBase =
  "w-full rounded-control border-2 border-border-input bg-transparent text-body text-text transition-[border-color,background-color] duration-instant placeholder:text-text-subtle hover:border-text-muted focus-visible:border-accent disabled:cursor-not-allowed disabled:border-border disabled:text-text-subtle disabled:hover:border-border data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:text-text-subtle aria-invalid:border-danger read-only:bg-surface";
