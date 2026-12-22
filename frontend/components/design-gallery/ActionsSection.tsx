"use client";

import { ArrowUpCircle, ArrowUpRight, Copy, Download, ExternalLink, MoreHorizontal, Plus, Rocket, RotateCcw, RotateCw, Settings, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, ButtonLink, type ButtonVariant } from "@/components/ui/Button";
import { ButtonGroup, ToolbarDivider } from "@/components/ui/ButtonGroup";
import { CopyButton } from "@/components/ui/CopyButton";
import { FilterChip } from "@/components/ui/FilterChip";
import { IconButton } from "@/components/ui/IconButton";
import { Kbd, Shortcut } from "@/components/ui/Kbd";
import { MenuItem, MenuSeparator } from "@/components/ui/Menu";
import { SplitButton } from "@/components/ui/SplitButton";
import { GallerySection, Specimen, SpecimenGrid } from "./GallerySection";

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost", "danger"];

function FilterChipSpecimen() {
  const [chips, setChips] = useState([
    { label: "Branch", value: "main" },
    { label: "Status", value: "Failed" },
  ]);
  return (
    <>
      {chips.map((chip) => (
        <FilterChip key={chip.label} label={chip.label} value={chip.value} onRemove={() => setChips((prev) => prev.filter((c) => c !== chip))} />
      ))}
      {chips.length === 0 && <span className="text-caption text-text-subtle">All removed</span>}
    </>
  );
}

export function ActionsSection() {
  return (
    <GallerySection id="actions" title="Buttons and actions" description="One primary action per view. Verbs in sentence case.">
      <SpecimenGrid>
        {VARIANTS.map((variant) => (
          <Specimen key={variant} label={variant}>
            <Button variant={variant} icon={variant === "danger" ? Trash2 : Rocket}>
              {variant === "danger" ? "Delete" : "Deploy"}
            </Button>
            <Button variant={variant} loading>
              Deploy
            </Button>
            <Button variant={variant} disabled>
              Disabled
            </Button>
          </Specimen>
        ))}
        <Specimen label="Sizes sm / md / lg">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
        </Specimen>
        <Specimen label="Disabled with a reason (hover or focus)">
          <Button variant="primary" icon={Rocket} disabled disabledReason="Connect a repository first">
            Deploy
          </Button>
        </Specimen>
        <Specimen label="Focus ring (static preview)">
          <Button className="outline-2 outline-offset-2 outline-focus">Focused</Button>
        </Specimen>
        <Specimen label="Button as link">
          <ButtonLink href="/dashboard/new" variant="primary" icon={Plus}>
            New project
          </ButtonLink>
          <ButtonLink href="/docs" external iconRight={ArrowUpRight}>
            Docs
          </ButtonLink>
        </Specimen>
        <Specimen label="Disabled: lighter border, subtle text, no opacity">
          <Button variant="secondary" icon={Rocket} disabled>
            Redeploy
          </Button>
          <IconButton icon={RotateCw} label="Refresh" variant="outline" disabled />
        </Specimen>
        <Specimen label="SplitButton (primary / secondary)">
          <SplitButton
            icon={Rocket}
            onClick={() => undefined}
            menuLabel="More deployment actions"
            menu={
              <>
                <MenuItem icon={ArrowUpCircle}>Promote</MenuItem>
                <MenuItem icon={RotateCcw}>Roll back to this</MenuItem>
                <MenuSeparator />
                <MenuItem icon={Square} tone="danger">
                  Stop
                </MenuItem>
              </>
            }
          >
            Redeploy
          </SplitButton>
          <SplitButton variant="secondary" size="sm" onClick={() => undefined} menuLabel="More actions" menu={<MenuItem icon={Copy}>Copy URL</MenuItem>}>
            Open
          </SplitButton>
        </Specimen>
        <Specimen label="ButtonGroup and toolbar divider">
          <ButtonGroup label="Live site actions">
            <IconButton icon={ExternalLink} label="Open live site" />
            <IconButton icon={MoreHorizontal} label="More actions" />
          </ButtonGroup>
          <ButtonGroup label="Export logs">
            <IconButton icon={Copy} label="Copy all lines" size="sm" />
            <IconButton icon={Download} label="Download as .txt" size="sm" />
          </ButtonGroup>
          <span className="flex items-center">
            <Button size="sm">24h</Button>
            <ToolbarDivider />
            <IconButton icon={Settings} label="Settings" variant="outline" />
          </span>
        </Specimen>
        <Specimen label="FilterChip (removable)">
          <FilterChipSpecimen />
        </Specimen>
        <Specimen label="IconButton (tooltip, shortcut; ghost / outline)">
          <IconButton icon={MoreHorizontal} label="More actions" />
          <IconButton icon={Copy} label="Copy" variant="outline" shortcut={["C"]} />
          <IconButton icon={Rocket} label="Deploy" loading />
          <IconButton icon={Trash2} label="Delete" disabled disabledReason="You can't delete the live deployment" />
        </Specimen>
        <Specimen label="CopyButton">
          <CopyButton value="https://storefront.example.dev" label="Copy URL" />
          <CopyButton value="a1b2c3d" variant="inline" />
        </Specimen>
        <Specimen label="Kbd and shortcuts">
          <Kbd>esc</Kbd>
          <Shortcut keys={["⌘", "K"]} />
          <Shortcut keys={["G", "P"]} sequence />
        </Specimen>
      </SpecimenGrid>
    </GallerySection>
  );
}
