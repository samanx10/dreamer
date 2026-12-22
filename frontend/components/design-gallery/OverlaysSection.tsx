"use client";

import { Copy, ExternalLink, Info, MoreHorizontal, RotateCcw, Rocket, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/Input";
import { Menu, MenuItem, MenuLinkItem, MenuSeparator } from "@/components/ui/Menu";
import { Popover } from "@/components/ui/Popover";
import { Sheet } from "@/components/ui/Sheet";
import { Tooltip } from "@/components/ui/Tooltip";
import { GallerySection, Specimen, SpecimenGrid } from "./GallerySection";

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function OverlaysSection() {
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <GallerySection id="overlays" title="Overlays" description="Focus is trapped in dialogs and returns to the trigger on close.">
      <SpecimenGrid>
        <Specimen label="Dialog">
          <Dialog
            trigger={<Button>Add variable</Button>}
            title="Add environment variable"
            description="Available to builds and the running app in the environments you pick."
            footer={<Button variant="primary">Save variable</Button>}
          >
            <div className="flex flex-col gap-4">
              <TextField label="Key" mono placeholder="DATABASE_URL" />
              <TextField label="Value" mono placeholder="postgres://…" />
            </div>
          </Dialog>
        </Specimen>
        <Specimen label="AlertDialog (type to confirm)">
          <AlertDialog
            trigger={<Button variant="danger" icon={Trash2}>Delete project</Button>}
            title="Delete storefront?"
            description="The project and its live deployment are removed immediately. This can't be undone."
            confirmLabel="Delete project"
            confirmText="storefront"
            onConfirm={() => wait(800)}
          />
          <AlertDialog
            trigger={<Button icon={RotateCcw}>Roll back</Button>}
            tone="default"
            title="Roll back to a1b2c3d?"
            description="Production switches to this deployment's build. You can roll forward again at any time."
            confirmLabel="Roll back"
            onConfirm={() => wait(600)}
          />
        </Specimen>
        <Specimen label="Menu">
          <Menu trigger={<IconButton icon={MoreHorizontal} label="Deployment actions" />}>
            <MenuItem icon={Rocket} shortcut={["R"]}>
              Redeploy
            </MenuItem>
            <MenuItem icon={RotateCcw}>Roll back to this</MenuItem>
            <MenuItem icon={Square} disabled>
              Stop
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={Copy}>Copy URL</MenuItem>
            <MenuLinkItem href="https://storefront.example.dev" external icon={ExternalLink}>
              Open live site
            </MenuLinkItem>
            <MenuSeparator />
            <MenuItem icon={Trash2} tone="danger">
              Delete
            </MenuItem>
          </Menu>
        </Specimen>
        <Specimen label="Tooltip and Popover">
          <Tooltip content="Deploys the production branch" shortcut={["D"]}>
            <Button icon={Rocket}>Hover me</Button>
          </Tooltip>
          <Popover trigger={<IconButton icon={Info} label="About build minutes" variant="secondary" />} title="Build minutes">
            Builds run on shared runners. Each build has 15 minutes before it times out.
          </Popover>
        </Specimen>
        <Specimen label="Sheet (mobile nav container)">
          <Button onClick={() => setSheetOpen(true)}>Open sheet</Button>
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen} title="Navigation">
            <p className="px-3 text-body text-text-muted">The mobile navigation renders the sidebar here.</p>
          </Sheet>
        </Specimen>
      </SpecimenGrid>
    </GallerySection>
  );
}
