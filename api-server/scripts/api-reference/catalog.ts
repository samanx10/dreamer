import type { DeploymentDetail, PublicDeployment, PublicLogLine } from '../../src/deployments/deployment.types';
import type { PublicEnvVariable } from '../../src/env-variables/env-variables.types';
import type { ProjectWithLatestDeployment, PublicProject } from '../../src/projects/project.types';
import type { ApiTokenContext } from '../../src/api-tokens/api-token.types';

/**
 * The words in the API reference. Methods, paths, scopes, parameters and
 * limits come from the code; summaries and example responses come from here.
 * Generation fails when a route has no entry or an entry has no route, and
 * the examples are typed against the API's own types, so tsc catches a
 * changed response shape.
 */

/** A value after JSON.stringify. */
type Json<T> = T extends Date
  ? string
  : T extends Array<infer Item>
    ? Json<Item>[]
    : T extends object
      ? { [Key in keyof T]: Json<T[Key]> }
      : T;

export interface TokenRouteDoc {
  title: string;
  summary: string;
  status: number;
  example: unknown;
}

export interface TokenRouteGroup {
  title: string;
  routes: Record<string, TokenRouteDoc>;
}

const PROJECT_ID = '7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11';
const DEPLOYMENT_ID = 'b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21';

const project: Json<PublicProject> = {
  id: PROJECT_ID,
  name: 'storefront',
  slug: 'storefront-a1b2c3',
  description: null,
  repoUrl: 'https://github.com/acme/storefront',
  repoFullName: 'acme/storefront',
  defaultBranch: 'main',
  isPrivate: false,
  activeDeploymentId: DEPLOYMENT_ID,
  lastDeployedAt: '2026-12-25T09:31:40.000Z',
  buildCommand: 'npm run build',
  installCommand: 'npm install',
  outputDirectory: 'dist',
  rootDirectory: null,
  detectedFramework: 'REACT_VITE',
  detectedDeploymentType: 'STATIC',
  autoDeployEnabled: true,
  autoDeployReady: true,
  repositoryId: 81234567,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const listedProject: Json<ProjectWithLatestDeployment> = {
  ...project,
  deploymentCount: 14,
  latestDeployment: {
    id: DEPLOYMENT_ID,
    slug: 'quick-amber-fox',
    status: 'RUNNING',
    url: 'https://storefront-a1b2c3.example.com',
    branch: 'main',
    commitMessage: 'Fix the cart total',
    commitAuthor: 'Ada',
    createdAt: '2026-12-25T09:30:58.000Z',
  },
  productionUrl: 'https://storefront-a1b2c3.example.com',
  requests24h: [12, 9, 4],
};

const deployment: Json<PublicDeployment> = {
  id: DEPLOYMENT_ID,
  projectId: PROJECT_ID,
  slug: 'quick-amber-fox',
  status: 'RUNNING',
  type: 'STATIC',
  framework: 'REACT_VITE',
  environment: 'PRODUCTION',
  branch: 'main',
  commitHash: '4f1c2d9e8b7a6054c3d2e1f0a9b8c7d6e5f40312',
  commitMessage: 'Fix the cart total',
  commitAuthor: 'Ada',
  deployedById: '0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90',
  url: 'https://storefront-a1b2c3.example.com',
  errorMessage: null,
  errorCode: null,
  errorStep: null,
  buildDurationMs: 41200,
  uploadedFileCount: 38,
  imageSizeBytes: null,
  triggeredBy: 'api',
  queuedAt: '2026-12-25T09:30:58.000Z',
  buildStartedAt: '2026-12-25T09:31:02.000Z',
  buildFinishedAt: '2026-12-25T09:31:40.000Z',
  deployedAt: '2026-12-25T09:31:40.000Z',
  stoppedAt: null,
  createdAt: '2026-12-25T09:30:58.000Z',
  isPinned: false,
  outputDeletedAt: null,
  promotedAt: null,
  instantRollbackAvailable: true,
};

const queued: Json<PublicDeployment> = {
  ...deployment,
  status: 'QUEUED',
  commitHash: null,
  commitMessage: null,
  commitAuthor: null,
  url: null,
  buildDurationMs: null,
  uploadedFileCount: null,
  buildStartedAt: null,
  buildFinishedAt: null,
  deployedAt: null,
  instantRollbackAvailable: false,
};

const detail: Json<DeploymentDetail> = {
  ...deployment,
  stateTransitions: [
    {
      id: '5b0f6a1c-1c39-4a7e-b0a7-7f3a5a2f4c10',
      fromStatus: 'UPLOADING',
      toStatus: 'RUNNING',
      reason: null,
      createdAt: '2026-12-25T09:31:40.000Z',
    },
  ],
};

const logLine: Json<PublicLogLine> = {
  id: '90412',
  level: 'INFO',
  message: 'vite v7.1.0 building for production...',
  sequence: 42,
  source: 'build',
  timestamp: '2026-12-25T09:31:21.000Z',
};

const envVariable: Json<PublicEnvVariable> = {
  id: '2f6f7f9e-8b43-4f6f-8a53-7a0c1b9d2e44',
  projectId: PROJECT_ID,
  key: 'DATABASE_URL',
  value: null,
  maskedValue: '••••••••',
  isSecret: true,
  environments: ['PRODUCTION', 'DEVELOPMENT'],
  description: null,
  createdAt: '2026-12-02T08:00:00.000Z',
  updatedAt: '2026-12-02T08:00:00.000Z',
};

const token: Json<ApiTokenContext> = {
  id: '3f3c7a52-0d5b-4a4e-9a35-0c0f5d6c1b77',
  name: 'CI',
  scopes: ['projects:read', 'deployments:read', 'deployments:write'],
  expiresAt: '2027-03-25T09:00:00.000Z',
};

export const TOKEN_ROUTES: TokenRouteGroup[] = [
  {
    title: 'Token',
    routes: {
      'GET /api/cli/whoami': {
        title: 'Check a token',
        summary: 'Returns who the token belongs to and what it can do. Works with any scope.',
        status: 200,
        example: { user: { id: '0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90', name: 'Ada', email: 'ada@example.com' }, token },
      },
    },
  },
  {
    title: 'Projects',
    routes: {
      'GET /api/projects': {
        title: 'List projects',
        summary: 'Every project you own, most recently updated first, each with its latest deployment. `productionUrl` is null until something is live.',
        status: 200,
        example: { projects: [listedProject] },
      },
      'GET /api/projects/:projectId': {
        title: 'Get a project',
        summary: 'One project with its build settings.',
        status: 200,
        example: { project },
      },
    },
  },
  {
    title: 'Deployments',
    routes: {
      'POST /api/projects/:projectId/deployments': {
        title: 'Start a deployment',
        summary:
          'Builds the newest commit of the production branch on GitHub. Nothing is uploaded from your machine. Answers at once with a `QUEUED` deployment; follow it with the next two endpoints. A `branch` other than the production branch is refused with `PREVIEW_DEPLOYMENTS_UNSUPPORTED`.',
        status: 201,
        example: { deployment: queued },
      },
      'GET /api/projects/:projectId/deployments': {
        title: 'List deployments',
        summary: 'Newest first. Pass `nextCursor` back as `cursor` for the next page; it is null on the last one.',
        status: 200,
        example: { deployments: [deployment], nextCursor: null },
      },
      'GET /api/deployments/:deploymentId': {
        title: 'Get a deployment',
        summary:
          'A build is finished when `status` is `RUNNING` (live), `READY` (built, not the live one), `FAILED`, `CANCELLED` or `STOPPED`. A failed one has `errorMessage`, `errorCode` and `errorStep`.',
        status: 200,
        example: { deployment: detail },
      },
      'GET /api/deployments/:deploymentId/logs': {
        title: 'Read build logs',
        summary:
          'Lines in order. To follow a build, ask again with `after` set to the `sequence` of the last line you have. `level` is `INFO`, `WARN`, `ERROR`, `DEBUG` or `SYSTEM`.',
        status: 200,
        example: { logs: [logLine] },
      },
      'POST /api/deployments/:deploymentId/rollback': {
        title: 'Roll back',
        summary:
          'Makes an earlier deployment live. `mode` is `instant` (200) when its output still exists, or `rebuild` (201) when its commit has to be built again, in which case `deployment` is the new one.',
        status: 200,
        example: { deployment, mode: 'instant' },
      },
      'POST /api/deployments/:deploymentId/promote': {
        title: 'Promote',
        summary: 'Makes a `READY` deployment live without a build.',
        status: 200,
        example: { deployment, mode: 'instant' },
      },
      'POST /api/deployments/:deploymentId/stop': {
        title: 'Stop or cancel',
        summary: 'Cancels a build that is still running, or takes a live deployment offline.',
        status: 200,
        example: { deployment: { ...deployment, status: 'STOPPED', stoppedAt: '2026-12-25T10:02:11.000Z' } },
      },
    },
  },
  {
    title: 'Environment variables',
    routes: {
      'GET /api/projects/:projectId/env-variables': {
        title: 'List variables',
        summary: 'Names, targets and descriptions. `value` is always null for secrets, and null for everything unless the token also has `env:reveal`.',
        status: 200,
        example: { envVariables: [envVariable] },
      },
      'POST /api/env-variables/:envVariableId/reveal': {
        title: 'Reveal a value',
        summary:
          'Returns one decrypted value. Every reveal is written to the audit log, and a project allows 30 reveals per user every 15 minutes (`REVEAL_RATE_LIMITED`).',
        status: 200,
        example: { value: 'postgres://user:password@db.example.com/storefront' },
      },
    },
  },
];

/** Routes API tokens can't use. One line each: they're listed so the reference is complete, not as a public contract. */
export const OTHER_ROUTES: Array<{ title: string; routes: Record<string, string> }> = [
  {
    title: 'Service',
    routes: {
      'GET /health': 'Is the API up?',
      'POST /api/webhooks/github': 'GitHub push events, verified by signature',
    },
  },
  {
    title: 'CLI sign-in',
    routes: {
      'POST /api/cli/login': 'Start `dreamer login`: returns a device code and the short code to type in the browser',
      'POST /api/cli/login/token': 'Poll for the answer; returns the token once',
      'GET /api/cli/login/requests/:userCode': 'Show which device is asking',
      'POST /api/cli/login/requests/:userCode/approve': 'Approve with a name, scopes and expiry',
      'POST /api/cli/login/requests/:userCode/deny': 'Refuse',
    },
  },
  {
    title: 'API tokens',
    routes: {
      'GET /api/tokens': 'List your tokens (never the token itself)',
      'POST /api/tokens': 'Create a token; the response is the only time it is shown',
      'DELETE /api/tokens/:tokenId': 'Revoke a token',
    },
  },
  {
    title: 'Account and sessions',
    routes: {
      'GET /api/auth/setup-status': 'Has the admin account been created?',
      'POST /api/auth/setup': 'Create the admin account; works once',
      'POST /api/auth/login': 'Sign in with email and password',
      'POST /api/auth/refresh': 'Exchange the refresh cookie for a new access token',
      'POST /api/auth/logout': 'Sign out this device',
      'POST /api/auth/logout-all': 'Sign out every device',
      'GET /api/auth/me': 'The signed-in user',
      'GET /api/auth/sessions': 'List signed-in devices',
      'DELETE /api/auth/sessions/:sessionId': 'Sign out one device',
      'POST /api/auth/change-password': 'Change the password',
      'PUT /api/auth/git-token': 'Save the GitHub token used to read repositories',
      'DELETE /api/auth/git-token': 'Remove the saved GitHub token',
    },
  },
  {
    title: 'GitHub',
    routes: {
      'GET /api/github/repos': 'Repositories the saved Git token can see',
      'GET /api/github/public-repos': 'Search public repositories',
      'GET /api/github/repo': 'Look up one repository by name',
      'GET /api/github/repo-contents': 'List a folder in a repository',
      'GET /api/github/branches': 'List branches',
    },
  },
  {
    title: 'Projects and settings',
    routes: {
      'POST /api/projects': 'Create a project',
      'PATCH /api/projects/:projectId': 'Change project settings',
      'DELETE /api/projects/:projectId': 'Delete a project',
      'GET /api/projects/:projectId/metrics': 'Traffic and response times',
      'GET /api/projects/:projectId/runtime-logs': 'Runtime logs of a dynamic project',
      'PATCH /api/deployments/:deploymentId': 'Pin or unpin a deployment',
      'POST /api/projects/:projectId/env-variables': 'Add an environment variable',
      'PATCH /api/env-variables/:envVariableId': 'Change an environment variable',
      'DELETE /api/env-variables/:envVariableId': 'Delete an environment variable',
      'GET /api/projects/:projectId/domains': 'List custom domains',
      'POST /api/projects/:projectId/domains': 'Add a custom domain',
      'POST /api/domains/:domainId/verify': 'Check the DNS records of a domain',
      'DELETE /api/domains/:domainId': 'Remove a custom domain',
      'GET /api/build-config/presets': 'Framework presets',
      'POST /api/build-config/detect': 'Detect the framework of a repository',
    },
  },
  {
    title: 'Notifications',
    routes: {
      'GET /api/notifications': 'Your notifications and unread count',
      'POST /api/notifications/read': 'Mark notifications as read',
      'GET /api/projects/:projectId/notifications/channels': 'List notification channels',
      'POST /api/projects/:projectId/notifications/channels': 'Add a notification channel',
      'PATCH /api/projects/:projectId/notifications/channels/:channelId': 'Change a notification channel',
      'DELETE /api/projects/:projectId/notifications/channels/:channelId': 'Remove a notification channel',
      'POST /api/projects/:projectId/notifications/channels/:channelId/rotate-secret': 'Replace a webhook signing secret',
      'POST /api/projects/:projectId/notifications/channels/:channelId/test': 'Send a test notification',
      'GET /api/projects/:projectId/notifications/deliveries': 'List delivery attempts',
      'POST /api/projects/:projectId/notifications/deliveries/:deliveryId/redeliver': 'Send a delivery again',
    },
  },
  {
    title: 'Templates and first run',
    routes: {
      'GET /api/templates': 'List templates',
      'POST /api/templates/:templateId/repository': 'Create a repository from a template',
      'GET /api/onboarding': 'First-run checklist status',
    },
  },
];
