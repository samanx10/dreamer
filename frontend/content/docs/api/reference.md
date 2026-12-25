# API Reference

Everything you can do over HTTP with an API token. This page is generated from the API's own routes, so it always matches the code.

## Authentication

Send a token in the `Authorization` header of every request. Create one in **Account → API tokens**, or run `dreamer login`. See [API tokens](./tokens.md) for scopes and safety.

```bash
export DREAMER_API_URL=https://api.example.com   # your Dreamer API
export DREAMER_TOKEN=dr_...                      # from your secret store

curl "$DREAMER_API_URL/api/cli/whoami" -H "Authorization: Bearer $DREAMER_TOKEN"
```

Requests and responses are JSON. Send `Content-Type: application/json` with a body.

## Errors

Every error has the same shape. `code` is stable, `error` is for people, and `requestId` helps when you report a problem.

```json
{
  "error": "This token needs the deployments:write scope",
  "code": "INSUFFICIENT_SCOPE",
  "requestId": "1f0c0a52-7f52-4a43-9f4e-0f0d5d3d7a10"
}
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | A parameter or the body is not valid |
| 401 | `API_TOKEN_INVALID` | Not a token we know |
| 401 | `API_TOKEN_EXPIRED` | Past its expiry date |
| 401 | `API_TOKEN_REVOKED` | Revoked in Account |
| 403 | `INSUFFICIENT_SCOPE` | The token lacks the scope this endpoint needs |
| 403 | `API_TOKEN_NOT_ALLOWED` | This endpoint only works with a signed-in dashboard session |
| 404 | `PROJECT_NOT_FOUND`, `DEPLOYMENT_NOT_FOUND` | It doesn't exist, or it isn't yours |
| 409 | varies | It can't be done in the current state |
| 429 | `RATE_LIMITED` | Slow down. The `RateLimit-Reset` header says for how many seconds |

## Token

### Check a token

`GET /api/cli/whoami`

Returns who the token belongs to and what it can do. Works with any scope.

- Scope: any
- Rate limit: 300 per minute per token

```bash
curl "$DREAMER_API_URL/api/cli/whoami" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "user": {
    "id": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
    "name": "Ada",
    "email": "ada@example.com"
  },
  "token": {
    "id": "3f3c7a52-0d5b-4a4e-9a35-0c0f5d6c1b77",
    "name": "CI",
    "scopes": [
      "projects:read",
      "deployments:read",
      "deployments:write"
    ],
    "expiresAt": "2027-03-25T09:00:00.000Z"
  }
}
```

## Projects

### List projects

`GET /api/projects`

Every project you own, most recently updated first, each with its latest deployment. `productionUrl` is null until something is live.

- Scope: `projects:read`
- Rate limit: 300 per minute per token

```bash
curl "$DREAMER_API_URL/api/projects" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "projects": [
    {
      "id": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
      "name": "storefront",
      "slug": "storefront-a1b2c3",
      "description": null,
      "repoUrl": "https://github.com/acme/storefront",
      "repoFullName": "acme/storefront",
      "defaultBranch": "main",
      "isPrivate": false,
      "activeDeploymentId": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
      "lastDeployedAt": "2026-12-25T09:31:40.000Z",
      "buildCommand": "npm run build",
      "installCommand": "npm install",
      "outputDirectory": "dist",
      "rootDirectory": null,
      "detectedFramework": "REACT_VITE",
      "detectedDeploymentType": "STATIC",
      "autoDeployEnabled": true,
      "autoDeployReady": true,
      "repositoryId": 81234567,
      "createdAt": "2026-12-01T10:00:00.000Z",
      "deploymentCount": 14,
      "latestDeployment": {
        "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
        "slug": "quick-amber-fox",
        "status": "RUNNING",
        "url": "https://storefront-a1b2c3.example.com",
        "branch": "main",
        "commitMessage": "Fix the cart total",
        "commitAuthor": "Ada",
        "createdAt": "2026-12-25T09:30:58.000Z"
      },
      "productionUrl": "https://storefront-a1b2c3.example.com",
      "requests24h": [
        12,
        9,
        4
      ]
    }
  ]
}
```

### Get a project

`GET /api/projects/:projectId`

One project with its build settings.

- Scope: `projects:read`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `projectId` | path | UUID | Yes |  |

```bash
curl "$DREAMER_API_URL/api/projects/$PROJECT_ID" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "project": {
    "id": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
    "name": "storefront",
    "slug": "storefront-a1b2c3",
    "description": null,
    "repoUrl": "https://github.com/acme/storefront",
    "repoFullName": "acme/storefront",
    "defaultBranch": "main",
    "isPrivate": false,
    "activeDeploymentId": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
    "lastDeployedAt": "2026-12-25T09:31:40.000Z",
    "buildCommand": "npm run build",
    "installCommand": "npm install",
    "outputDirectory": "dist",
    "rootDirectory": null,
    "detectedFramework": "REACT_VITE",
    "detectedDeploymentType": "STATIC",
    "autoDeployEnabled": true,
    "autoDeployReady": true,
    "repositoryId": 81234567,
    "createdAt": "2026-12-01T10:00:00.000Z"
  }
}
```

## Deployments

### Start a deployment

`POST /api/projects/:projectId/deployments`

Builds the newest commit of the production branch on GitHub. Nothing is uploaded from your machine. Answers at once with a `QUEUED` deployment; follow it with the next two endpoints. A `branch` other than the production branch is refused with `PREVIEW_DEPLOYMENTS_UNSUPPORTED`.

- Scope: `deployments:write`
- Rate limit: 300 per minute per token; 30 per hour per user

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `projectId` | path | UUID | Yes |  |
| `branch` | body | string | No | Up to 255 characters |

```bash
curl -X POST "$DREAMER_API_URL/api/projects/$PROJECT_ID/deployments" \
  -H "Authorization: Bearer $DREAMER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Answers `201`:

```json
{
  "deployment": {
    "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
    "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
    "slug": "quick-amber-fox",
    "status": "QUEUED",
    "type": "STATIC",
    "framework": "REACT_VITE",
    "environment": "PRODUCTION",
    "branch": "main",
    "commitHash": null,
    "commitMessage": null,
    "commitAuthor": null,
    "deployedById": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
    "url": null,
    "errorMessage": null,
    "errorCode": null,
    "errorStep": null,
    "buildDurationMs": null,
    "uploadedFileCount": null,
    "imageSizeBytes": null,
    "triggeredBy": "api",
    "queuedAt": "2026-12-25T09:30:58.000Z",
    "buildStartedAt": null,
    "buildFinishedAt": null,
    "deployedAt": null,
    "stoppedAt": null,
    "createdAt": "2026-12-25T09:30:58.000Z",
    "isPinned": false,
    "outputDeletedAt": null,
    "promotedAt": null,
    "instantRollbackAvailable": false
  }
}
```

### List deployments

`GET /api/projects/:projectId/deployments`

Newest first. Pass `nextCursor` back as `cursor` for the next page; it is null on the last one.

- Scope: `deployments:read`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `projectId` | path | UUID | Yes |  |
| `cursor` | query | string | No |  |
| `limit` | query | integer | No | 1 to 50. Default `20` |
| `branch` | query | string | No |  |
| `status` | query | string | No | One of `QUEUED`, `LAUNCHING`, `BUILDING`, `UPLOADING`, `STARTING`, `RUNNING`, `READY`, `SLEEPING`, `WAKING`, `STOPPED`, `FAILED`, `CANCELLED`, `ERROR` |
| `environment` | query | string | No | One of `PRODUCTION`, `PREVIEW` |
| `dateFrom` | query | ISO date | No |  |
| `dateTo` | query | ISO date | No |  |

```bash
curl "$DREAMER_API_URL/api/projects/$PROJECT_ID/deployments" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "deployments": [
    {
      "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
      "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
      "slug": "quick-amber-fox",
      "status": "RUNNING",
      "type": "STATIC",
      "framework": "REACT_VITE",
      "environment": "PRODUCTION",
      "branch": "main",
      "commitHash": "4f1c2d9e8b7a6054c3d2e1f0a9b8c7d6e5f40312",
      "commitMessage": "Fix the cart total",
      "commitAuthor": "Ada",
      "deployedById": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
      "url": "https://storefront-a1b2c3.example.com",
      "errorMessage": null,
      "errorCode": null,
      "errorStep": null,
      "buildDurationMs": 41200,
      "uploadedFileCount": 38,
      "imageSizeBytes": null,
      "triggeredBy": "api",
      "queuedAt": "2026-12-25T09:30:58.000Z",
      "buildStartedAt": "2026-12-25T09:31:02.000Z",
      "buildFinishedAt": "2026-12-25T09:31:40.000Z",
      "deployedAt": "2026-12-25T09:31:40.000Z",
      "stoppedAt": null,
      "createdAt": "2026-12-25T09:30:58.000Z",
      "isPinned": false,
      "outputDeletedAt": null,
      "promotedAt": null,
      "instantRollbackAvailable": true
    }
  ],
  "nextCursor": null
}
```

### Get a deployment

`GET /api/deployments/:deploymentId`

A build is finished when `status` is `RUNNING` (live), `READY` (built, not the live one), `FAILED`, `CANCELLED` or `STOPPED`. A failed one has `errorMessage`, `errorCode` and `errorStep`.

- Scope: `deployments:read`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `deploymentId` | path | UUID | Yes |  |

```bash
curl "$DREAMER_API_URL/api/deployments/$DEPLOYMENT_ID" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "deployment": {
    "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
    "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
    "slug": "quick-amber-fox",
    "status": "RUNNING",
    "type": "STATIC",
    "framework": "REACT_VITE",
    "environment": "PRODUCTION",
    "branch": "main",
    "commitHash": "4f1c2d9e8b7a6054c3d2e1f0a9b8c7d6e5f40312",
    "commitMessage": "Fix the cart total",
    "commitAuthor": "Ada",
    "deployedById": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
    "url": "https://storefront-a1b2c3.example.com",
    "errorMessage": null,
    "errorCode": null,
    "errorStep": null,
    "buildDurationMs": 41200,
    "uploadedFileCount": 38,
    "imageSizeBytes": null,
    "triggeredBy": "api",
    "queuedAt": "2026-12-25T09:30:58.000Z",
    "buildStartedAt": "2026-12-25T09:31:02.000Z",
    "buildFinishedAt": "2026-12-25T09:31:40.000Z",
    "deployedAt": "2026-12-25T09:31:40.000Z",
    "stoppedAt": null,
    "createdAt": "2026-12-25T09:30:58.000Z",
    "isPinned": false,
    "outputDeletedAt": null,
    "promotedAt": null,
    "instantRollbackAvailable": true,
    "stateTransitions": [
      {
        "id": "5b0f6a1c-1c39-4a7e-b0a7-7f3a5a2f4c10",
        "fromStatus": "UPLOADING",
        "toStatus": "RUNNING",
        "reason": null,
        "createdAt": "2026-12-25T09:31:40.000Z"
      }
    ]
  }
}
```

### Read build logs

`GET /api/deployments/:deploymentId/logs`

Lines in order. To follow a build, ask again with `after` set to the `sequence` of the last line you have. `level` is `INFO`, `WARN`, `ERROR`, `DEBUG` or `SYSTEM`.

- Scope: `deployments:read`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `deploymentId` | path | UUID | Yes |  |
| `after` | query | integer | No | At least 0. Default `0` |
| `limit` | query | integer | No | 1 to 1000. Default `500` |

```bash
curl "$DREAMER_API_URL/api/deployments/$DEPLOYMENT_ID/logs" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "logs": [
    {
      "id": "90412",
      "level": "INFO",
      "message": "vite v7.1.0 building for production...",
      "sequence": 42,
      "source": "build",
      "timestamp": "2026-12-25T09:31:21.000Z"
    }
  ]
}
```

### Roll back

`POST /api/deployments/:deploymentId/rollback`

Makes an earlier deployment live. `mode` is `instant` (200) when its output still exists, or `rebuild` (201) when its commit has to be built again, in which case `deployment` is the new one.

- Scope: `deployments:write`
- Rate limit: 300 per minute per token; 30 per hour per user

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `deploymentId` | path | UUID | Yes |  |

```bash
curl -X POST "$DREAMER_API_URL/api/deployments/$DEPLOYMENT_ID/rollback" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "deployment": {
    "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
    "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
    "slug": "quick-amber-fox",
    "status": "RUNNING",
    "type": "STATIC",
    "framework": "REACT_VITE",
    "environment": "PRODUCTION",
    "branch": "main",
    "commitHash": "4f1c2d9e8b7a6054c3d2e1f0a9b8c7d6e5f40312",
    "commitMessage": "Fix the cart total",
    "commitAuthor": "Ada",
    "deployedById": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
    "url": "https://storefront-a1b2c3.example.com",
    "errorMessage": null,
    "errorCode": null,
    "errorStep": null,
    "buildDurationMs": 41200,
    "uploadedFileCount": 38,
    "imageSizeBytes": null,
    "triggeredBy": "api",
    "queuedAt": "2026-12-25T09:30:58.000Z",
    "buildStartedAt": "2026-12-25T09:31:02.000Z",
    "buildFinishedAt": "2026-12-25T09:31:40.000Z",
    "deployedAt": "2026-12-25T09:31:40.000Z",
    "stoppedAt": null,
    "createdAt": "2026-12-25T09:30:58.000Z",
    "isPinned": false,
    "outputDeletedAt": null,
    "promotedAt": null,
    "instantRollbackAvailable": true
  },
  "mode": "instant"
}
```

### Promote

`POST /api/deployments/:deploymentId/promote`

Makes a `READY` deployment live without a build.

- Scope: `deployments:write`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `deploymentId` | path | UUID | Yes |  |

```bash
curl -X POST "$DREAMER_API_URL/api/deployments/$DEPLOYMENT_ID/promote" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "deployment": {
    "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
    "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
    "slug": "quick-amber-fox",
    "status": "RUNNING",
    "type": "STATIC",
    "framework": "REACT_VITE",
    "environment": "PRODUCTION",
    "branch": "main",
    "commitHash": "4f1c2d9e8b7a6054c3d2e1f0a9b8c7d6e5f40312",
    "commitMessage": "Fix the cart total",
    "commitAuthor": "Ada",
    "deployedById": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
    "url": "https://storefront-a1b2c3.example.com",
    "errorMessage": null,
    "errorCode": null,
    "errorStep": null,
    "buildDurationMs": 41200,
    "uploadedFileCount": 38,
    "imageSizeBytes": null,
    "triggeredBy": "api",
    "queuedAt": "2026-12-25T09:30:58.000Z",
    "buildStartedAt": "2026-12-25T09:31:02.000Z",
    "buildFinishedAt": "2026-12-25T09:31:40.000Z",
    "deployedAt": "2026-12-25T09:31:40.000Z",
    "stoppedAt": null,
    "createdAt": "2026-12-25T09:30:58.000Z",
    "isPinned": false,
    "outputDeletedAt": null,
    "promotedAt": null,
    "instantRollbackAvailable": true
  },
  "mode": "instant"
}
```

### Stop or cancel

`POST /api/deployments/:deploymentId/stop`

Cancels a build that is still running, or takes a live deployment offline.

- Scope: `deployments:write`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `deploymentId` | path | UUID | Yes |  |

```bash
curl -X POST "$DREAMER_API_URL/api/deployments/$DEPLOYMENT_ID/stop" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "deployment": {
    "id": "b0c6a3de-52f1-4d0c-8f6e-6f6f7f0f9a21",
    "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
    "slug": "quick-amber-fox",
    "status": "STOPPED",
    "type": "STATIC",
    "framework": "REACT_VITE",
    "environment": "PRODUCTION",
    "branch": "main",
    "commitHash": "4f1c2d9e8b7a6054c3d2e1f0a9b8c7d6e5f40312",
    "commitMessage": "Fix the cart total",
    "commitAuthor": "Ada",
    "deployedById": "0d9b0d5e-6a53-4b7e-8d2e-3a3f1c5b7e90",
    "url": "https://storefront-a1b2c3.example.com",
    "errorMessage": null,
    "errorCode": null,
    "errorStep": null,
    "buildDurationMs": 41200,
    "uploadedFileCount": 38,
    "imageSizeBytes": null,
    "triggeredBy": "api",
    "queuedAt": "2026-12-25T09:30:58.000Z",
    "buildStartedAt": "2026-12-25T09:31:02.000Z",
    "buildFinishedAt": "2026-12-25T09:31:40.000Z",
    "deployedAt": "2026-12-25T09:31:40.000Z",
    "stoppedAt": "2026-12-25T10:02:11.000Z",
    "createdAt": "2026-12-25T09:30:58.000Z",
    "isPinned": false,
    "outputDeletedAt": null,
    "promotedAt": null,
    "instantRollbackAvailable": true
  }
}
```

## Environment variables

### List variables

`GET /api/projects/:projectId/env-variables`

Names, targets and descriptions. `value` is always null for secrets, and null for everything unless the token also has `env:reveal`.

- Scope: `env:read`
- Rate limit: 300 per minute per token

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `projectId` | path | UUID | Yes |  |
| `environment` | query | string | No | One of `PRODUCTION`, `PREVIEW`, `DEVELOPMENT` |

```bash
curl "$DREAMER_API_URL/api/projects/$PROJECT_ID/env-variables" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "envVariables": [
    {
      "id": "2f6f7f9e-8b43-4f6f-8a53-7a0c1b9d2e44",
      "projectId": "7c1e5f0a-3f0e-4a57-9c55-0f6f2a1b8d11",
      "key": "DATABASE_URL",
      "value": null,
      "maskedValue": "••••••••",
      "isSecret": true,
      "environments": [
        "PRODUCTION",
        "DEVELOPMENT"
      ],
      "description": null,
      "createdAt": "2026-12-02T08:00:00.000Z",
      "updatedAt": "2026-12-02T08:00:00.000Z"
    }
  ]
}
```

### Reveal a value

`POST /api/env-variables/:envVariableId/reveal`

Returns one decrypted value. Every reveal is written to the audit log, and a project allows 30 reveals per user every 15 minutes (`REVEAL_RATE_LIMITED`).

- Scope: `env:reveal`
- Rate limit: 300 per minute per token; 60 per 15 minutes per IP address

| Name | In | Type | Required | Notes |
|---|---|---|---|---|
| `envVariableId` | path | UUID | Yes |  |

```bash
curl -X POST "$DREAMER_API_URL/api/env-variables/$ENV_VARIABLE_ID/reveal" \
  -H "Authorization: Bearer $DREAMER_TOKEN"
```

Answers `200`:

```json
{
  "value": "postgres://user:password@db.example.com/storefront"
}
```

## Not available to tokens

API tokens are refused here with `API_TOKEN_NOT_ALLOWED`, or the endpoint needs no credentials at all. The dashboard uses these; they can change without notice.

### Service

| Method | Path | Access | What it does |
|---|---|---|---|
| GET | `/health` | Public | Is the API up? |
| POST | `/api/webhooks/github` | Public | GitHub push events, verified by signature |

### CLI sign-in

| Method | Path | Access | What it does |
|---|---|---|---|
| POST | `/api/cli/login` | Public | Start `dreamer login`: returns a device code and the short code to type in the browser |
| POST | `/api/cli/login/token` | Public | Poll for the answer; returns the token once |
| GET | `/api/cli/login/requests/:userCode` | Session | Show which device is asking |
| POST | `/api/cli/login/requests/:userCode/approve` | Session | Approve with a name, scopes and expiry |
| POST | `/api/cli/login/requests/:userCode/deny` | Session | Refuse |

### API tokens

| Method | Path | Access | What it does |
|---|---|---|---|
| GET | `/api/tokens` | Session | List your tokens (never the token itself) |
| POST | `/api/tokens` | Session | Create a token; the response is the only time it is shown |
| DELETE | `/api/tokens/:tokenId` | Session | Revoke a token |

### Account and sessions

| Method | Path | Access | What it does |
|---|---|---|---|
| GET | `/api/auth/setup-status` | Public | Has the admin account been created? |
| POST | `/api/auth/setup` | Public | Create the admin account; works once |
| POST | `/api/auth/login` | Public | Sign in with email and password |
| POST | `/api/auth/refresh` | Public | Exchange the refresh cookie for a new access token |
| POST | `/api/auth/logout` | Public | Sign out this device |
| POST | `/api/auth/logout-all` | Session | Sign out every device |
| GET | `/api/auth/me` | Session | The signed-in user |
| GET | `/api/auth/sessions` | Session | List signed-in devices |
| DELETE | `/api/auth/sessions/:sessionId` | Session | Sign out one device |
| POST | `/api/auth/change-password` | Session | Change the password |
| PUT | `/api/auth/git-token` | Session | Save the GitHub token used to read repositories |
| DELETE | `/api/auth/git-token` | Session | Remove the saved GitHub token |

### GitHub

| Method | Path | Access | What it does |
|---|---|---|---|
| GET | `/api/github/repos` | Session | Repositories the saved Git token can see |
| GET | `/api/github/public-repos` | Session | Search public repositories |
| GET | `/api/github/repo` | Session | Look up one repository by name |
| GET | `/api/github/repo-contents` | Session | List a folder in a repository |
| GET | `/api/github/branches` | Session | List branches |

### Projects and settings

| Method | Path | Access | What it does |
|---|---|---|---|
| POST | `/api/projects` | Session | Create a project |
| PATCH | `/api/projects/:projectId` | Session | Change project settings |
| DELETE | `/api/projects/:projectId` | Session | Delete a project |
| GET | `/api/projects/:projectId/metrics` | Session | Traffic and response times |
| GET | `/api/projects/:projectId/runtime-logs` | Session | Runtime logs of a dynamic project |
| PATCH | `/api/deployments/:deploymentId` | Session | Pin or unpin a deployment |
| POST | `/api/projects/:projectId/env-variables` | Session | Add an environment variable |
| PATCH | `/api/env-variables/:envVariableId` | Session | Change an environment variable |
| DELETE | `/api/env-variables/:envVariableId` | Session | Delete an environment variable |
| GET | `/api/projects/:projectId/domains` | Session | List custom domains |
| POST | `/api/projects/:projectId/domains` | Session | Add a custom domain |
| POST | `/api/domains/:domainId/verify` | Session | Check the DNS records of a domain |
| DELETE | `/api/domains/:domainId` | Session | Remove a custom domain |
| GET | `/api/build-config/presets` | Session | Framework presets |
| POST | `/api/build-config/detect` | Session | Detect the framework of a repository |

### Notifications

| Method | Path | Access | What it does |
|---|---|---|---|
| GET | `/api/notifications` | Session | Your notifications and unread count |
| POST | `/api/notifications/read` | Session | Mark notifications as read |
| GET | `/api/projects/:projectId/notifications/channels` | Session | List notification channels |
| POST | `/api/projects/:projectId/notifications/channels` | Session | Add a notification channel |
| PATCH | `/api/projects/:projectId/notifications/channels/:channelId` | Session | Change a notification channel |
| DELETE | `/api/projects/:projectId/notifications/channels/:channelId` | Session | Remove a notification channel |
| POST | `/api/projects/:projectId/notifications/channels/:channelId/rotate-secret` | Session | Replace a webhook signing secret |
| POST | `/api/projects/:projectId/notifications/channels/:channelId/test` | Session | Send a test notification |
| GET | `/api/projects/:projectId/notifications/deliveries` | Session | List delivery attempts |
| POST | `/api/projects/:projectId/notifications/deliveries/:deliveryId/redeliver` | Session | Send a delivery again |

### Templates and first run

| Method | Path | Access | What it does |
|---|---|---|---|
| GET | `/api/templates` | Session | List templates |
| POST | `/api/templates/:templateId/repository` | Session | Create a repository from a template |
| GET | `/api/onboarding` | Session | First-run checklist status |
