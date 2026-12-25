"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { NewProjectWizard } from "@/components/new-project/NewProjectWizard";
import { TemplateSetup } from "@/components/new-project/TemplateSetup";

export default function NewProjectPage() {
  return (
    <Suspense fallback={null}>
      <NewProject />
    </Suspense>
  );
}

function NewProject() {
  const templateId = useSearchParams().get("template");
  return templateId ? <TemplateSetup key={templateId} templateId={templateId} /> : <NewProjectWizard />;
}
