"use client";

import { CheckCircle2, Info, TriangleAlert, XCircle } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Toaster as SonnerToaster } from "sonner";
import { Spinner } from "./Spinner";

export { toast } from "sonner";

const MOBILE_QUERY = "(max-width: 639px)";

function subscribeMobile(listener: () => void) {
  const media = window.matchMedia(MOBILE_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

const iconProps = { width: 16, height: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

/**
 * Lives in the root layout so toasts survive navigation. Bottom-right on
 * desktop, top on mobile, at most 3 visible. Styled with tokens (unstyled
 * sonner), so it follows the app theme.
 */
export function Toaster() {
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );

  return (
    <SonnerToaster
      position={isMobile ? "top-center" : "bottom-right"}
      visibleToasts={3}
      gap={8}
      offset={16}
      mobileOffset={12}
      icons={{
        success: <CheckCircle2 {...iconProps} className="text-success" />,
        error: <XCircle {...iconProps} className="text-danger" />,
        warning: <TriangleAlert {...iconProps} className="text-warning" />,
        info: <Info {...iconProps} className="text-accent" />,
        loading: <Spinner size={16} className="text-text-muted" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-full items-start gap-3 rounded-card border border-border bg-surface-raised p-3 text-body text-text shadow-popover",
          icon: "mt-0.5 flex shrink-0 items-center",
          content: "flex min-w-0 flex-1 flex-col gap-0.5",
          title: "text-body-strong text-text",
          description: "text-caption text-text-muted",
          actionButton:
            "ml-auto h-7 shrink-0 self-center rounded-control border border-border-input bg-surface px-2 text-body font-medium text-text transition-colors duration-instant hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
          cancelButton:
            "h-7 shrink-0 self-center rounded-control px-2 text-body font-medium text-text-muted hover:bg-surface-hover",
          closeButton: "text-text-subtle hover:text-text",
        },
      }}
    />
  );
}
