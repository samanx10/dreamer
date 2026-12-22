"use client";

import { Sheet } from "@/components/ui/Sheet";
import { SidebarNav } from "./SidebarNav";
import { useShell } from "./shell-context";

/** The same navigation in a sheet below lg. Following any link closes it. */
export function MobileNav() {
  const { mobileNavOpen, setMobileNavOpen } = useShell();

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen} title="Navigation" hideTitle>
      <div
        className="flex h-full min-h-0 flex-col"
        // React events bubble through portals, so links in the project-switcher menu count too.
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest("a[href]")) setMobileNavOpen(false);
        }}
      >
        <SidebarNav collapsed={false} showCollapseToggle={false} />
      </div>
    </Sheet>
  );
}
