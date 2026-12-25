// Mirrors src/generated/prisma/enums.ts's DeploymentStatus on the API —
// keep in sync if the schema's enum ever changes.
export type DeploymentStatus =
  | "QUEUED"
  | "LAUNCHING"
  | "BUILDING"
  | "UPLOADING"
  | "STARTING"
  | "RUNNING"
  | "READY"
  | "SLEEPING"
  | "WAKING"
  | "STOPPED"
  | "FAILED"
  | "CANCELLED"
  | "ERROR";

export type LogLevel = "INFO" | "WARN" | "ERROR" | "DEBUG" | "SYSTEM";

// Mirrors EnvironmentTarget from the API's generated Prisma enums.
export type EnvironmentTarget = "PRODUCTION" | "PREVIEW" | "DEVELOPMENT";

// Mirrors Framework from the API's generated Prisma enums.
export type Framework =
  | "REACT_CRA"
  | "REACT_VITE"
  | "VUE"
  | "SVELTE"
  | "NEXT_STATIC"
  | "NEXT_SSR"
  | "EXPRESS"
  | "FASTIFY"
  | "HONO"
  | "STATIC_HTML"
  | "UNKNOWN";

export type DeploymentType = "STATIC" | "DYNAMIC";

// Mirrors PublicProject from the API's src/projects/project.types.ts.
export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  repoUrl: string;
  repoFullName: string | null;
  defaultBranch: string;
  isPrivate: boolean;
  activeDeploymentId: string | null;
  lastDeployedAt: string | null;
  createdAt: string;
  buildCommand: string | null;
  installCommand: string | null;
  outputDirectory: string | null;
  rootDirectory: string | null;
  // NEW — read-only labels of what the new-project wizard detected at
  // creation time. See the build-config detection guide.
  detectedFramework: Framework | null;
  detectedDeploymentType: DeploymentType | null;
  autoDeployEnabled: boolean;
  // Whether a push can trigger a deploy: the project has a linked
  // repositoryId. Push-to-deploy itself also needs ENABLE_PUSH_DEPLOY and
  // GITHUB_WEBHOOK_SECRET on the server, which the API doesn't report here.
  autoDeployReady: boolean;
  repositoryId: number | null;
}

// Mirrors LatestDeploymentSummary from project.types.ts.
export interface LatestDeploymentSummary {
  id: string;
  slug: string;
  status: DeploymentStatus;
  url: string | null;
  branch: string;
  commitMessage: string | null;
  /** Missing from older APIs. */
  commitAuthor?: string | null;
  createdAt: string;
}

// Mirrors ProjectWithLatestDeployment from project.types.ts.
export interface ProjectWithLatestDeployment extends Project {
  deploymentCount: number;
  latestDeployment: LatestDeploymentSummary | null;
  /** The URL serving traffic. undefined from older APIs: read it through productionUrlOf(). */
  productionUrl?: string | null;
  /** Requests per hour, oldest first. null or missing when unavailable. */
  requests24h?: number[] | null;
}

// Mirrors PublicDeployment from the API's src/deployments/deployment.types.ts.
export interface Deployment {
  id: string;
  projectId: string;
  slug: string;
  status: DeploymentStatus;
  type: "STATIC" | "DYNAMIC" | null;
  framework: string | null;
  branch: string;
  commitHash: string | null;
  commitMessage: string | null;
  commitAuthor: string | null;
  url: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  errorStep: string | null;
  buildDurationMs: number | null;
  uploadedFileCount: number | null;
  imageSizeBytes: number | null;
  environment: EnvironmentTarget;
  deployedById: string | null;
  triggeredBy: string;
  queuedAt: string;
  buildStartedAt: string | null;
  buildFinishedAt: string | null;
  deployedAt: string | null;
  stoppedAt: string | null;
  createdAt: string;
  /** Retention never deletes a pinned deployment's output. */
  isPinned: boolean;
  /** Set once retention deleted the output; it can then only be rebuilt. */
  outputDeletedAt: string | null;
  promotedAt: string | null;
  /** Rollback (or promote, when READY) switches to it without a rebuild. */
  instantRollbackAvailable: boolean;
}

// Mirrors PublicStateTransition.
export interface StateTransition {
  id: string;
  fromStatus: DeploymentStatus | null;
  toStatus: DeploymentStatus;
  reason: string | null;
  createdAt: string;
}

export interface DeploymentDetail extends Deployment {
  stateTransitions: StateTransition[];
}

// Mirrors PublicLogLine.
export interface LogLine {
  id: string;
  level: LogLevel;
  message: string;
  sequence: number;
  source: string | null;
  timestamp: string;
}

// Mirrors PublicEnvVariable from the API's src/env-variables/env-variables.types.ts.
export interface EnvVariable {
  id: string;
  projectId: string;
  key: string;
  value: string | null;
  maskedValue: string;
  isSecret: boolean;
  environments: EnvironmentTarget[];
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export const ACTIVE_STATUSES: DeploymentStatus[] = ["QUEUED", "BUILDING", "UPLOADING", "STARTING"];
export const TERMINAL_STATUSES: DeploymentStatus[] = ["RUNNING", "READY", "STOPPED", "FAILED", "CANCELLED"];

// Mirrors deployment.service.ts's NON_STOPPABLE_STATUSES exactly.
export const NON_STOPPABLE_STATUSES: DeploymentStatus[] = ["STOPPED", "FAILED", "CANCELLED"];

// Mirrors deployment.service.ts's ROLLBACK_TARGET_STATUSES.
export const ROLLBACK_TARGET_STATUSES: DeploymentStatus[] = ["RUNNING", "READY", "STOPPED"];

// Mirrors RollbackMode: instant switched the live pointer, rebuild queued a new deployment.
export type RollbackMode = "instant" | "rebuild";

// ---------------------------------------------------------------------------
// New-project wizard types
// ---------------------------------------------------------------------------

// Mirrors RepoEntry from the API's src/integrations/github-repo.service.ts.
export interface RepoEntry {
  name: string;
  path: string;
  type: "file" | "dir";
}

// Mirrors the repo shape listReposHandler/searchPublicReposHandler return:
// repos the stored personal access token can see, or public search results.
// Either works for manual deploys, and for push-to-deploy once
// GITHUB_WEBHOOK_SECRET + ENABLE_PUSH_DEPLOY are configured.
export interface GithubRepoSummary {
  repositoryId: number;
  fullName: string;
  name: string;
  defaultBranch: string;
  isPrivate: boolean;
  updatedAt: string;
}

// Mirrors PublicTemplate from the API's src/templates/template.types.ts.
export interface Template {
  id: string;
  name: string;
  description: string;
  repoFullName: string;
  defaultBranch: string;
}

// Mirrors OnboardingStatus from the API's src/onboarding/onboarding.service.ts.
export interface OnboardingStatus {
  /** A GitHub token is stored on this server. */
  gitTokenSet: boolean;
  project: { id: string; name: string } | null;
  deployment: { id: string; status: DeploymentStatus } | null;
  hasBeenLive: boolean;
}

// Mirrors RepoBranch from the API's src/integrations/github-repo.service.ts.
export interface RepoBranch {
  name: string;
  isDefault: boolean;
}

// Mirrors FrameworkPresetId from the API's src/build-config/framework-presets.ts.
// Kept as a plain string union here (not imported — the frontend has no
// access to the API's TS source) so adding a new preset on the backend
// only breaks this file's type-checking if the frontend genuinely needs to
// know about it (e.g. to render a distinct icon), rather than silently
// becoming "any string is valid" the way an un-typed string would.
export type FrameworkPresetId =
  | "nextjs-static"
  | "nextjs-ssr"
  | "vite"
  | "cra"
  | "angular"
  | "gatsby"
  | "sveltekit"
  | "astro"
  | "nuxt"
  | "vue-cli"
  | "static";

// Mirrors DetectedBuildConfig from the API's src/build-config/build-config.types.ts.
export interface DetectedBuildConfig {
  framework: {
    id: FrameworkPresetId;
    label: string;
    deploymentType: DeploymentType;
    requiresUnsupportedRuntime: boolean;
  };
  matchedOn: string | null;
  installCommand: string;
  buildCommand: string;
  outputDirectory: string;
}

// Mirrors PublicFrameworkPreset from the API's src/build-config/framework-presets.ts.
export interface PublicFrameworkPreset {
  id: FrameworkPresetId;
  label: string;
  installCommand: string;
  buildCommand: string;
  outputDirectory: string;
}

// Metrics — mirrors the API's src/metrics/metrics.types.ts.

export type MetricsRange = "1h" | "24h" | "7d" | "30d";

export interface MetricsSeriesPoint {
  timestamp: string;
  requests: number;
  visits: number;
  /** @deprecated Same value as visits; older APIs only send this. */
  visitors?: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  avgResponseTimeMs: number;
  /** null when the point has too few requests for a percentile. */
  p50Ms?: number | null;
  p95Ms?: number | null;
  bytesTransferred: number;
}

export interface MetricTotals {
  requests: number;
  visits: number;
  /** @deprecated Same value as visits. */
  visitors?: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  errorRate: number;
  /** 5xx only. */
  serverErrorRate?: number;
  avgResponseTimeMs: number;
  /** Time to first byte. null when latencySamples is too low. */
  p50Ms?: number | null;
  p95Ms?: number | null;
  latencySamples?: number;
  maxResponseTimeMs: number;
  bytesTransferred: number;
}

// null means "no previous-period baseline to compare against" — render as
// "—", never as 0% or an arrow.
export interface MetricComparison {
  requests: number | null;
  visits: number | null;
  /** @deprecated Same value as visits. */
  visitors?: number | null;
  errorRate: number | null;
  serverErrorRate?: number | null;
  avgResponseTimeMs: number | null;
  p50Ms?: number | null;
  p95Ms?: number | null;
  bytesTransferred?: number | null;
}

/** The last half hour, whatever range is selected. */
export interface SiteHealth {
  status: "healthy" | "degraded" | "failing" | "quiet" | "idle" | "offline";
  reason: "server_errors" | "slow" | null;
  windowMinutes: number;
  requests: number;
  serverErrors: number;
  p95Ms: number | null;
  usualP95Ms: number | null;
  lastRequestAt: string | null;
}

export interface TopPaths {
  paths: { path: string; requests: number; status4xx: number; status5xx: number }[];
  /** Requests on unlisted paths included. */
  totalRequests: number;
}

// Optional fields are missing when the API is older than the dashboard.
export interface ProjectMetricsSummary {
  range: MetricsRange;
  totals: MetricTotals;
  previousTotals?: MetricTotals;
  comparedToPreviousPeriod: MetricComparison;
  series: MetricsSeriesPoint[];
  /** The period before, point for point. */
  previousSeries?: MetricsSeriesPoint[];
  topPaths?: TopPaths;
  health?: SiteHealth;
  /** Requests a percentile needs. */
  minSamples?: { p50: number; p95: number };
}

// Runtime logs: mirrors the API's src/runtime-logs/runtime-logs.types.ts.

export type RuntimeLogRange = "15m" | "1h" | "6h" | "24h" | "7d";

export type RuntimeLogsState = "ok" | "static" | "not_deployed" | "not_running";

export interface RuntimeLogLine {
  id: string;
  timestamp: string;
  message: string;
  level: "ERROR" | "WARN" | "INFO";
  source: "app";
  truncated: boolean;
}

export interface RuntimeLogsPage {
  state: RuntimeLogsState;
  /** Oldest first. */
  lines: RuntimeLogLine[];
  olderCursor: string | null;
}

export type SslStatus = "pending" | "issuing" | "active" | "error";

// Mirrors PublicCustomDomain from the API's src/domains/custom-domain.types.ts.
export interface CustomDomain {
  id: string;
  projectId: string;
  domain: string;
  verified: boolean;
  verifiedAt: string | null;
  sslStatus: SslStatus;
  sslIssuedAt: string | null;
  sslExpiresAt: string | null;
  createdAt: string;
  dns: {
    verification: { type: "TXT"; host: string; value: string } | null;
    routing: { type: "CNAME"; host: string; value: string };
  };
}
