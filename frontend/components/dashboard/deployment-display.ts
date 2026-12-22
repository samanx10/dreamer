import type { Deployment, EnvironmentTarget } from "@/lib/dashboard-types";

/** Display helpers shared by the project, overview and deployment pages. */

export function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/** The subject line of a commit message. */
export function firstLine(message: string | null | undefined): string | null {
  const line = message?.split("\n")[0]?.trim();
  return line ? line : null;
}

export function shortHash(hash: string | null | undefined): string | null {
  return hash ? hash.slice(0, 7) : null;
}

export const ENVIRONMENT_LABELS: Record<EnvironmentTarget, string> = {
  PRODUCTION: "Production",
  PREVIEW: "Preview",
  DEVELOPMENT: "Development",
};

const TRIGGER_LABELS: Record<string, string> = {
  manual: "Manual",
  api: "API",
  rollback: "Rollback",
  webhook: "Git push",
};

export function triggerLabel(triggeredBy: string): string {
  return TRIGGER_LABELS[triggeredBy] ?? triggeredBy;
}

const FRAMEWORK_LABELS: Record<string, string> = {
  REACT_CRA: "Create React App",
  REACT_VITE: "React (Vite)",
  VUE: "Vue",
  SVELTE: "Svelte",
  NEXT_STATIC: "Next.js (static export)",
  NEXT_SSR: "Next.js (SSR)",
  EXPRESS: "Express",
  FASTIFY: "Fastify",
  HONO: "Hono",
  STATIC_HTML: "Static HTML",
  UNKNOWN: "Not detected",
};

export function frameworkLabel(framework: string | null | undefined): string | null {
  if (!framework) return null;
  return FRAMEWORK_LABELS[framework] ?? framework;
}

/** Milliseconds from the first build step to the end, while running too (pass now). */
export function elapsedBuildMs(deployment: Deployment, now: number): number | null {
  if (deployment.buildDurationMs != null) return deployment.buildDurationMs;
  const start = deployment.buildStartedAt ?? deployment.queuedAt;
  if (!start) return null;
  const end = deployment.buildFinishedAt ? new Date(deployment.buildFinishedAt).getTime() : now;
  return Math.max(0, end - new Date(start).getTime());
}
