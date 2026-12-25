"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CloneConfirm, InvalidCloneLink } from "@/components/new-project/CloneConfirm";
import { parseGithubRepo } from "@/lib/deploy-link";

export default function ClonePage() {
  return (
    <Suspense fallback={null}>
      <CloneFromLink />
    </Suspense>
  );
}

function CloneFromLink() {
  const values = useSearchParams().getAll("repo");
  const repoFullName = values.length === 1 ? parseGithubRepo(values[0]) : null;
  return repoFullName ? <CloneConfirm key={repoFullName} repoFullName={repoFullName} /> : <InvalidCloneLink />;
}
