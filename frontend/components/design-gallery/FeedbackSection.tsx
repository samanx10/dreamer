"use client";

import { FolderGit2, Plus } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toaster";
import { ApiError } from "@/lib/api-error";
import { reportError, runMutation } from "@/lib/mutation";
import { GallerySection, Specimen, SpecimenGrid } from "./GallerySection";

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function FeedbackSection() {
  return (
    <GallerySection
      id="feedback"
      title="Feedback"
      description="Mutations report through toasts; read failures render a Callout with Retry in the page."
    >
      <SpecimenGrid className="lg:grid-cols-2">
        <Callout tone="info" title="Builds run in a fresh container">
          Install and build commands run from the root directory you set.
        </Callout>
        <Callout tone="success" title="Domain verified">
          storefront.example.dev now serves the live deployment.
        </Callout>
        <Callout tone="warning" title="Auto-deploy is off">
          Pushes to main won&apos;t deploy until you turn it back on in Settings.
        </Callout>
        <Callout tone="danger" title="Couldn't load deployments" requestId="req_7f3c2a91" onRetry={() => undefined}>
          The API didn&apos;t respond. Check your connection and retry.
        </Callout>
      </SpecimenGrid>

      <Specimen label="Toasts (sonner, max 3 visible)">
        <Button
          onClick={() =>
            void runMutation({
              action: () => wait(400).then(() => ({ id: "dep_1", projectId: "demo" })),
              success: "Deployment started",
              successAction: () => ({ label: "View logs", onClick: () => toast("Logs open on the deployment page") }),
              error: "Couldn't start deployment",
            })
          }
        >
          Success with action
        </Button>
        <Button
          onClick={() =>
            reportError("Couldn't save variable", new ApiError("Key must start with a letter.", "VALIDATION", "req_19ab02"))
          }
        >
          Error with request ID
        </Button>
        <Button
          onClick={() =>
            toast.promise(wait(1200), { loading: "Verifying domain…", success: "Domain verified", error: "Couldn't verify domain" })
          }
        >
          Loading to result
        </Button>
      </Specimen>

      <SpecimenGrid>
        <Specimen label="Spinner 14 / 16 / 20">
          <Spinner size={14} />
          <Spinner size={16} />
          <Spinner size={20} label="Loading" />
        </Specimen>
        <Specimen label="Skeleton shaped like a project card" className="sm:col-span-2">
          <SkeletonGroup className="flex w-full max-w-sm flex-col gap-3 rounded-card border border-border bg-surface p-4">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-48" />
          </SkeletonGroup>
        </Specimen>
      </SpecimenGrid>

      <SpecimenGrid className="lg:grid-cols-2">
        <EmptyState
          icon={FolderGit2}
          title="No projects yet"
          description="Import a Git repository and Dreamer builds and deploys it on every push."
          action={
            <ButtonLink href="/dashboard/new" variant="primary" icon={Plus}>
              Import a repository
            </ButtonLink>
          }
        />
        <EmptyState
          size="inline"
          icon={FolderGit2}
          title="No projects match “api”"
          description="Try a shorter name or clear the search."
          action={<Button size="sm">Clear search</Button>}
        />
      </SpecimenGrid>
    </GallerySection>
  );
}
