import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * The type scale tokens in globals.css (`text-caption`, `text-title`, ...)
 * are font sizes. Without this, tailwind-merge reads them as colours and a
 * later `text-accent` would drop the size, so e.g. a pill inside a heading
 * inherited the heading's size.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["micro", "caption", "body", "body-strong", "lead", "title-sm", "title", "display"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
