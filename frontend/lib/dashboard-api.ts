import { apiFetch } from "./api-client";
import { ApiError, extractRequestId } from "./api-error";
import * as authApi from "./auth";
import { runMutation, type MutationOptions } from "./mutation";
import { notifyDeploymentEvent } from "./deployment-events";
import { notifyProjectsChanged } from "./projects-events";
export { ApiError, describeApiError, getErrorRequestId } from "./api-error";
export { isReportedError, type MutationOptions } from "./mutation";
import type {
  CustomDomain, // NEW
  Deployment,
  DeploymentDetail,
  DeploymentStatus,
  DetectedBuildConfig, // NEW
  EnvVariable,
  EnvironmentTarget,
  FrameworkPresetId, // NEW
  GithubRepoSummary, // NEW
  LogLine,
  MetricsRange, // NEW
  Project,
  ProjectWithLatestDeployment,
  OnboardingStatus,
  ProjectMetricsSummary,
  RuntimeLogRange,
  RuntimeLogsPage,
  PublicFrameworkPreset, // NEW
  RepoBranch, // NEW
  Template,
  RepoEntry, // NEW
  RollbackMode,
} from "./dashboard-types";

export async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error ?? "The request failed. Try again.", data?.code, extractRequestId(data, res));
  }
  return data as T;
}

/** For endpoints that return no body (DELETE): throws an ApiError carrying the requestId. */
export async function ensureOk(res: Response, fallback: string): Promise<void> {
  if (res.ok) return;
  const data = await res.json().catch(() => null);
  throw new ApiError(data?.error ?? fallback, data?.code, extractRequestId(data, res));
}

/*
 * Every mutation below goes through runMutation (lib/mutation.tsx): it shows
 * exactly one success or error toast, so pages must not add inline banners for
 * the same failure. Pass { silent: true } in batch flows and toast once.
 */

// Projects

export async function listProjects(): Promise<ProjectWithLatestDeployment[]> {
  const res = await apiFetch("/api/projects");
  const data = await parseJson<{ projects: ProjectWithLatestDeployment[] }>(res);
  return data.projects;
}

export interface CreateProjectInput {
  name: string;
  repoUrl: string;
  // From the repo picker (see GithubRepoSummary).
  repositoryId?: number;
  defaultBranch?: string;
  description?: string;
  isPrivate?: boolean;
  // NEW — set by the new-project wizard after the root-directory and
  // build-config steps. See createProjectSchema on the API for the
  // authoritative shape this mirrors.
  rootDirectory?: string;
  buildCommand?: string;
  installCommand?: string;
  outputDirectory?: string;
  frameworkPresetId?: FrameworkPresetId;
}

export function createProject(input: CreateProjectInput, opts?: MutationOptions): Promise<Project> {
  return runMutation({
    action: async () => {
      const res = await apiFetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ project: Project }>(res);
      return data.project;
    },
    success: (project) => `Created ${project.name}`,
    error: "Couldn't create project",
    onSuccess: notifyProjectsChanged,
    ...opts,
  });
}

export async function getProject(projectId: string): Promise<Project> {
  const res = await apiFetch(`/api/projects/${projectId}`);
  const data = await parseJson<{ project: Project }>(res);
  return data.project;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  defaultBranch?: string;
  buildCommand?: string;
  installCommand?: string;
  outputDirectory?: string;
  rootDirectory?: string;
  autoDeployEnabled?: boolean;
  repositoryId?: number;
}

export function updateProject(projectId: string, input: UpdateProjectInput, opts?: MutationOptions): Promise<Project> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ project: Project }>(res);
      return data.project;
    },
    success: "Settings saved",
    error: "Couldn't save settings",
    onSuccess: notifyProjectsChanged,
    ...opts,
  });
}

export function deleteProject(projectId: string, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/projects/${projectId}`, { method: "DELETE" });
      await ensureOk(res, "The project wasn't deleted. Try again.");
    },
    success: "Project deleted",
    error: "Couldn't delete project",
    onSuccess: notifyProjectsChanged,
    ...opts,
  });
}

// New-project wizard: read-only browsing of the repos the stored personal
// access token can see. Setting or clearing the token lives in lib/auth.ts
// (Account > Git).

/** One public repository by exact name, or a private one the stored token can read. */
export async function getGithubRepo(fullName: string): Promise<GithubRepoSummary> {
  const res = await apiFetch(`/api/github/repo?${new URLSearchParams({ fullName })}`);
  return (await parseJson<{ repo: GithubRepoSummary }>(res)).repo;
}

export async function listTemplates(): Promise<Template[]> {
  const res = await apiFetch("/api/templates");
  return (await parseJson<{ templates: Template[] }>(res)).templates;
}

/** Creates a repository in the GitHub account the stored token belongs to. Never retried here: the caller shows what failed. */
export async function createRepositoryFromTemplate(
  templateId: string,
  input: { name: string; isPrivate: boolean },
): Promise<GithubRepoSummary> {
  const res = await apiFetch(`/api/templates/${encodeURIComponent(templateId)}/repository`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return (await parseJson<{ repository: GithubRepoSummary }>(res)).repository;
}

export async function getOnboardingStatus(): Promise<OnboardingStatus> {
  const res = await apiFetch("/api/onboarding");
  return (await parseJson<{ onboarding: OnboardingStatus }>(res)).onboarding;
}

/** Every repo the stored token can see: the wizard's "Import Git Repository" step. Empty until a token is set. */
export async function listGithubRepos(): Promise<GithubRepoSummary[]> {
  const res = await apiFetch("/api/github/repos");
  const data = await parseJson<{ repos: GithubRepoSummary[] }>(res);
  return data.repos;
}

/**
 * Searches ANY public GitHub repo by name. Works with no token set, and
 * for public repos the token's account doesn't own.
 */
export async function searchPublicRepos(query: string): Promise<GithubRepoSummary[]> {
  const params = new URLSearchParams({ query });
  const res = await apiFetch(`/api/github/public-repos?${params}`);
  const data = await parseJson<{ repos: GithubRepoSummary[] }>(res);
  return data.repos;
}

/**
 * Lists one directory level of a GitHub repo, for the wizard's
 * root-directory picker: one call per expanded folder, not recursive.
 */
export async function listGithubRepoContents(repoFullName: string, branch: string, path = ""): Promise<RepoEntry[]> {
  const params = new URLSearchParams({ repoFullName, branch, path });
  const res = await apiFetch(`/api/github/repo-contents?${params}`);
  const data = await parseJson<{ entries: RepoEntry[] }>(res);
  return data.entries;
}

/**
 * Lists a repo's branches, default branch flagged: shared by the wizard's
 * branch picker and the project-settings "Production Branch" dropdown.
 */
export async function listRepoBranches(repoFullName: string, defaultBranch: string): Promise<RepoBranch[]> {
  const params = new URLSearchParams({ repoFullName, defaultBranch });
  const res = await apiFetch(`/api/github/branches?${params}`);
  const data = await parseJson<{ branches: RepoBranch[] }>(res);
  return data.branches;
}

/**
 * Lists every framework preset and its default install/build/output
 * commands — fetched once when the wizard mounts, used both to populate
 * the "Application Preset" dropdown's options and to re-fill the build
 * config fields when the user manually picks a different preset than
 * what /detect returned (a local, instant UI action — no need to re-hit
 * GitHub for that).
 */
export async function listFrameworkPresets(): Promise<PublicFrameworkPreset[]> {
  const res = await apiFetch("/api/build-config/presets");
  const data = await parseJson<{ presets: PublicFrameworkPreset[] }>(res);
  return data.presets;
}

/**
 * Resolves the framework/build-config detection for a chosen root
 * directory — called right after the user confirms that step in the
 * wizard. See build-config.service.ts on the API for what this actually
 * inspects (config files, package.json dependencies, lockfiles).
 */
export async function detectBuildConfig(repoFullName: string, branch: string, rootDirectory: string): Promise<DetectedBuildConfig> {
  const res = await apiFetch("/api/build-config/detect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repoFullName, branch, rootDirectory }),
  });
  const data = await parseJson<{ detected: DetectedBuildConfig }>(res);
  return data.detected;
}

// Deployments

function deploymentLogsAction(deployment: Deployment) {
  return { label: "View logs", href: `/project/${deployment.projectId}/deployments/${deployment.id}` };
}

export function createDeployment(projectId: string, branch?: string, opts?: MutationOptions): Promise<Deployment> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/projects/${projectId}/deployments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(branch ? { branch } : {}),
      });
      const data = await parseJson<{ deployment: Deployment }>(res);
      return data.deployment;
    },
    success: "Deployment started",
    successAction: deploymentLogsAction,
    error: "Couldn't start deployment",
    onSuccess: (deployment) => {
      notifyProjectsChanged();
      notifyDeploymentEvent({ kind: "started", deployment });
    },
    ...opts,
  });
}

export async function listDeployments(
  projectId: string,
  opts: {
    cursor?: string;
    limit?: number;
    branch?: string;
    status?: DeploymentStatus;
    environment?: "PRODUCTION" | "PREVIEW";
    dateFrom?: string;
    dateTo?: string;
  } = {}
): Promise<{ deployments: Deployment[]; nextCursor: string | null }> {
  const params = new URLSearchParams();
  if (opts.cursor) params.set("cursor", opts.cursor);
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.branch) params.set("branch", opts.branch);
  if (opts.status) params.set("status", opts.status);
  if (opts.environment) params.set("environment", opts.environment);
  if (opts.dateFrom) params.set("dateFrom", opts.dateFrom);
  if (opts.dateTo) params.set("dateTo", opts.dateTo);

  const res = await apiFetch(`/api/projects/${projectId}/deployments?${params}`);
  return parseJson(res);
}

export async function getDeployment(deploymentId: string): Promise<DeploymentDetail> {
  const res = await apiFetch(`/api/deployments/${deploymentId}`);
  const data = await parseJson<{ deployment: DeploymentDetail }>(res);
  return data.deployment;
}

const LOG_PAGE_SIZE = 1000; // the API's maximum

/** Every stored line after a sequence number. The API pages from the start, and a failed build's error is at the end. */
export async function getDeploymentLogs(deploymentId: string, afterSequence = 0): Promise<LogLine[]> {
  const logs: LogLine[] = [];
  for (;;) {
    const after = logs[logs.length - 1]?.sequence ?? afterSequence;
    const res = await apiFetch(`/api/deployments/${deploymentId}/logs?after=${after}&limit=${LOG_PAGE_SIZE}`);
    const page = (await parseJson<{ logs: LogLine[] }>(res)).logs;
    logs.push(...page);
    if (page.length < LOG_PAGE_SIZE) return logs;
  }
}

export interface RollbackResult {
  deployment: Deployment;
  mode: RollbackMode;
}

/** instant: the target itself is now live. rebuild: a new deployment rebuilding the target's commit. */
export function rollbackDeployment(deploymentId: string, opts?: MutationOptions): Promise<RollbackResult> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/deployments/${deploymentId}/rollback`, { method: "POST" });
      return parseJson<RollbackResult>(res);
    },
    success: ({ deployment, mode }) =>
      mode === "instant" ? "Rolled back instantly" : `Rebuilding ${deployment.commitHash?.slice(0, 7) ?? deployment.slug}`,
    successAction: ({ deployment, mode }) => (mode === "rebuild" ? deploymentLogsAction(deployment) : undefined),
    error: "Couldn't roll back",
    onSuccess: ({ deployment, mode }) => {
      notifyProjectsChanged();
      notifyDeploymentEvent({ kind: "rolledBack", deployment, mode });
    },
    ...opts,
  });
}

const STOP_RESULT: Partial<Record<Deployment["status"], string>> = {
  STARTING: "Stopping…",
  LAUNCHING: "Canceling…",
  CANCELLED: "Deployment canceled",
};

export function stopDeployment(deploymentId: string, opts?: MutationOptions): Promise<Deployment> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/deployments/${deploymentId}/stop`, { method: "POST" });
      const data = await parseJson<{ deployment: Deployment }>(res);
      return data.deployment;
    },
    // A stop during STARTING is recorded and finishes once the start settles.
    // The same goes for a cancel while the build is launching.
    success: (deployment) => STOP_RESULT[deployment.status] ?? "Deployment stopped",
    error: "Couldn't stop deployment",
    onSuccess: (deployment) => {
      notifyProjectsChanged();
      notifyDeploymentEvent({ kind: "stopped", deployment });
    },
    ...opts,
  });
}

/** Makes a READY deployment live without rebuilding. */
export function promoteDeployment(deploymentId: string, opts?: MutationOptions): Promise<Deployment> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/deployments/${deploymentId}/promote`, { method: "POST" });
      const data = await parseJson<{ deployment: Deployment }>(res);
      return data.deployment;
    },
    success: "Promoted to production",
    error: "Couldn't promote deployment",
    onSuccess: (deployment) => {
      notifyProjectsChanged();
      notifyDeploymentEvent({ kind: "promoted", deployment });
    },
    ...opts,
  });
}

export function setDeploymentPinned(deploymentId: string, isPinned: boolean, opts?: MutationOptions): Promise<Deployment> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/deployments/${deploymentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned }),
      });
      const data = await parseJson<{ deployment: Deployment }>(res);
      return data.deployment;
    },
    success: isPinned ? "Deployment pinned" : "Deployment unpinned",
    error: isPinned ? "Couldn't pin deployment" : "Couldn't unpin deployment",
    ...opts,
  });
}

// Environment Variables

export interface EnvVariableInput {
  key: string;
  value: string;
  environments: EnvironmentTarget[];
  isSecret?: boolean;
  description?: string;
}

export async function listEnvVariables(projectId: string): Promise<EnvVariable[]> {
  const res = await apiFetch(`/api/projects/${projectId}/env-variables`);
  const data = await parseJson<{ envVariables: EnvVariable[] }>(res);
  return data.envVariables;
}

export function createEnvVariable(
  projectId: string,
  input: EnvVariableInput,
  opts?: MutationOptions
): Promise<EnvVariable> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/projects/${projectId}/env-variables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ envVariable: EnvVariable }>(res);
      return data.envVariable;
    },
    success: (variable) => `Added ${variable.key}`,
    error: "Couldn't add variable",
    ...opts,
  });
}

export function updateEnvVariable(
  envVariableId: string,
  input: Partial<EnvVariableInput>,
  opts?: MutationOptions
): Promise<EnvVariable> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/env-variables/${envVariableId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await parseJson<{ envVariable: EnvVariable }>(res);
      return data.envVariable;
    },
    success: (variable) => `Saved ${variable.key}`,
    error: "Couldn't save variable",
    ...opts,
  });
}

export function deleteEnvVariable(envVariableId: string, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/env-variables/${envVariableId}`, { method: "DELETE" });
      await ensureOk(res, "The variable wasn't deleted. Try again.");
    },
    success: "Variable deleted",
    error: "Couldn't delete variable",
    ...opts,
  });
}

export async function revealEnvVariable(envVariableId: string): Promise<string> {
  const res = await apiFetch(`/api/env-variables/${envVariableId}/reveal`, { method: "POST" });
  const data = await parseJson<{ value: string }>(res);
  return data.value;
}

// Metrics

export async function getProjectMetrics(projectId: string, range: MetricsRange): Promise<ProjectMetricsSummary> {
  const res = await apiFetch(`/api/projects/${projectId}/metrics?range=${range}`);
  const data = await parseJson<{ metrics: ProjectMetricsSummary }>(res);
  return data.metrics;
}

// Runtime logs

export async function getRuntimeLogs(
  projectId: string,
  query: { range: RuntimeLogRange; search?: string; cursor?: string; after?: number },
): Promise<RuntimeLogsPage> {
  const params = new URLSearchParams({ range: query.range });
  if (query.search) params.set("q", query.search);
  if (query.cursor) params.set("cursor", query.cursor);
  if (query.after) params.set("after", String(query.after));
  const res = await apiFetch(`/api/projects/${projectId}/runtime-logs?${params}`);
  const data = await parseJson<{ logs: RuntimeLogsPage }>(res);
  return data.logs;
}

// Custom Domains

export async function listCustomDomains(projectId: string): Promise<CustomDomain[]> {
  const res = await apiFetch(`/api/projects/${projectId}/domains`);
  const data = await parseJson<{ domains: CustomDomain[] }>(res);
  return data.domains;
}

export function createCustomDomain(projectId: string, domain: string, opts?: MutationOptions): Promise<CustomDomain> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/projects/${projectId}/domains`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain }),
      });
      const data = await parseJson<{ domain: CustomDomain }>(res);
      return data.domain;
    },
    success: (created) => `Added ${created.domain}`,
    successDescription: "Add the DNS records shown, then verify.",
    error: "Couldn't add domain",
    ...opts,
  });
}

/** Triggers the API's own DNS TXT lookup for this domain — see custom-domain.service.ts's verifyCustomDomain. Throws (via parseJson/ApiError) with a specific message when the record isn't found or doesn't match yet, safe to show directly to the user. */
export function verifyCustomDomain(domainId: string, opts?: MutationOptions): Promise<CustomDomain> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/domains/${domainId}/verify`, { method: "POST" });
      const data = await parseJson<{ domain: CustomDomain }>(res);
      return data.domain;
    },
    success: (verified) => `Verified ${verified.domain}`,
    error: "Couldn't verify domain",
    ...opts,
  });
}

export function deleteCustomDomain(domainId: string, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: async () => {
      const res = await apiFetch(`/api/domains/${domainId}`, { method: "DELETE" });
      await ensureOk(res, "The domain wasn't removed. Try again.");
    },
    success: "Domain removed",
    error: "Couldn't remove domain",
    ...opts,
  });
}

// Account (wraps lib/auth.ts so account mutations report through the same toasts)

export function changePassword(input: authApi.ChangePasswordInput, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: () => authApi.changePassword(input),
    success: "Password changed",
    successDescription: "Other devices were signed out.",
    error: "Couldn't change password",
    ...opts,
  });
}

export function revokeSession(sessionId: string, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: () => authApi.revokeSession(sessionId),
    success: "Session revoked",
    error: "Couldn't revoke session",
    ...opts,
  });
}

export function signOutEverywhere(opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: () => authApi.logoutAll(),
    success: "Signed out of all devices",
    error: "Couldn't sign out of all devices",
    ...opts,
  });
}

export function saveGitToken(personalAccessToken: string, opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: () => authApi.setGitToken(personalAccessToken),
    success: "Git token saved",
    error: "Couldn't save the git token",
    ...opts,
  });
}

export function removeGitToken(opts?: MutationOptions): Promise<void> {
  return runMutation({
    action: () => authApi.clearGitToken(),
    success: "Git token removed",
    error: "Couldn't remove the git token",
    ...opts,
  });
}
