"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, TextareaField, TextField } from "@/components/ui/Input";
import { RadioDot } from "@/components/ui/RadioDot";
import { Select } from "@/components/ui/Select";
import { Stepper } from "@/components/ui/Stepper";
import { Switch } from "@/components/ui/Switch";
import { GallerySection, Specimen, SpecimenGrid } from "./GallerySection";

const ENVIRONMENTS = [
  { value: "production", label: "Production" },
  { value: "preview", label: "Preview" },
  { value: "development", label: "Development", hint: "Local only" },
  { value: "staging", label: "Staging", disabled: true },
] as const;

type Environment = (typeof ENVIRONMENTS)[number]["value"];

export function FormsSection() {
  const [environment, setEnvironment] = useState<Environment | null>("production");
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [notify, setNotify] = useState(false);
  const [step, setStep] = useState(1);
  const [folder, setFolder] = useState("apps/web");

  return (
    <GallerySection id="forms" title="Fields" description="Label above, helper or error below. Mono for keys and commands.">
      <SpecimenGrid>
        <TextField label="Project name" placeholder="my-app" helper="Lowercase letters, numbers and hyphens." />
        <TextField label="Build command" mono defaultValue="npm run build" hint="Optional" />
        <TextField label="Output directory" mono defaultValue="dist/" error="This folder doesn't exist after the build." />
        <TextField label="Root directory" mono defaultValue="apps/web" disabled helper="Set when the project was imported." />
        <TextField label="Repository" mono defaultValue="acme/storefront" readOnly />
        <TextareaField label="Description" placeholder="What does this project do?" />
        <Specimen label="Input sizes">
          <Input size="sm" aria-label="Small input" placeholder="Small" className="w-40" />
          <Input aria-label="Medium input" placeholder="Medium" className="w-40" />
        </Specimen>
        <Specimen label="Select (one option disabled)">
          <div className="w-56">
            <Select<Environment>
              aria-label="Environment"
              value={environment}
              onValueChange={setEnvironment}
              options={ENVIRONMENTS.map((e) => ({ ...e }))}
            />
          </div>
        </Specimen>
        <Specimen label="Select invalid / disabled">
          <div className="w-40">
            <Select aria-label="Region" value={null} onValueChange={() => undefined} invalid options={[{ value: "eu", label: "Europe" }]} placeholder="Pick a region" />
          </div>
          <div className="w-40">
            <Select aria-label="Plan" value="free" onValueChange={() => undefined} disabled options={[{ value: "free", label: "Free" }]} />
          </div>
        </Specimen>
        <Specimen label="Switch" className="sm:col-span-2">
          <div className="flex w-full max-w-sm flex-col gap-4">
            <Switch
              checked={autoDeploy}
              onCheckedChange={setAutoDeploy}
              label="Deploy on push"
              description="Every push to the production branch starts a deployment."
            />
            <Switch checked={notify} onCheckedChange={setNotify} label="Email me when a build fails" />
            <Switch checked onCheckedChange={() => undefined} disabled label="Disabled (on)" />
          </div>
        </Specimen>
        <Specimen label="Stepper" className="sm:col-span-2">
          <Stepper steps={["Import", "Configure", "Deploy"]} current={step} />
          <Button variant="secondary" size="sm" onClick={() => setStep((s) => (s + 1) % 4)}>
            Next step
          </Button>
        </Specimen>
        <Specimen label="Radio rows">
          <div role="radiogroup" aria-label="Folder" className="flex w-56 flex-col">
            {["./", "apps/web", "apps/docs"].map((path) => (
              <div
                key={path}
                role="radio"
                aria-checked={folder === path}
                tabIndex={folder === path ? 0 : -1}
                onClick={() => setFolder(path)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setFolder(path);
                }}
                className={`flex h-8 cursor-pointer items-center gap-2 rounded-control px-2 font-mono text-body text-text ${folder === path ? "bg-surface-hover" : "hover:bg-surface-hover"}`}
              >
                <RadioDot checked={folder === path} />
                {path}
              </div>
            ))}
          </div>
        </Specimen>
      </SpecimenGrid>
    </GallerySection>
  );
}
