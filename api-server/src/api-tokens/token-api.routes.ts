import { Router } from 'express';
import {
  createDeploymentHandler,
  getDeploymentHandler,
  getDeploymentLogsHandler,
  listDeploymentsHandler,
  promoteDeploymentHandler,
  rollbackDeploymentHandler,
  stopDeploymentHandler,
} from '../deployments/deployment.controller';
import {
  createDeploymentSchema,
  deploymentIdParamSchema,
  listDeploymentLogsSchema,
  listDeploymentsQuerySchema,
} from '../deployments/deployment.types';
import { listEnvVariablesHandler, revealEnvVariableHandler } from '../env-variables/env-variables.controller';
import { envVariableIdParamSchema, listEnvVariablesQuerySchema } from '../env-variables/env-variables.types';
import { apiTokenDeployRateLimiter, revealEnvVariableRateLimiter } from '../middleware/rate-limiter.middleware';
import { validate } from '../middleware/validate.middleware';
import { getProjectHandler, listProjectsHandler } from '../projects/project.controller';
import { projectIdParamSchema } from '../projects/project.types';
import { whoamiHandler } from './api-token.controller';
import { requireScope } from './api-token.middleware';
import { API_SCOPES } from './api-token.types';

/**
 * The complete list of what an API token can reach. Mounted before the
 * session routes in app.ts; requests without an API token fall through to
 * them, and requests WITH one that match nothing here are refused by
 * requireAuth. So a new route added to any other router is closed to tokens
 * until someone adds a line to this file.
 *
 * Keep each line's validation, rate limiter and handler the same as the
 * session route it mirrors. tests/integration/api-tokens/token-access.test.ts
 * compares them, and walks every registered route to prove the rest is closed.
 */
export const tokenApiRouter = Router();

tokenApiRouter.get('/api/cli/whoami', requireScope(...API_SCOPES), whoamiHandler);

tokenApiRouter.get('/api/projects', requireScope('projects:read'), listProjectsHandler);
tokenApiRouter.get('/api/projects/:projectId', requireScope('projects:read'), validate(projectIdParamSchema), getProjectHandler);

tokenApiRouter.get(
  '/api/projects/:projectId/deployments',
  requireScope('deployments:read'),
  validate(listDeploymentsQuerySchema),
  listDeploymentsHandler
);
tokenApiRouter.get(
  '/api/deployments/:deploymentId',
  requireScope('deployments:read'),
  validate(deploymentIdParamSchema),
  getDeploymentHandler
);
tokenApiRouter.get(
  '/api/deployments/:deploymentId/logs',
  requireScope('deployments:read'),
  validate(listDeploymentLogsSchema),
  getDeploymentLogsHandler
);

tokenApiRouter.post(
  '/api/projects/:projectId/deployments',
  requireScope('deployments:write'),
  apiTokenDeployRateLimiter,
  validate(createDeploymentSchema),
  createDeploymentHandler
);
// A rollback can start a build too, so it shares the deploy budget.
tokenApiRouter.post(
  '/api/deployments/:deploymentId/rollback',
  requireScope('deployments:write'),
  apiTokenDeployRateLimiter,
  validate(deploymentIdParamSchema),
  rollbackDeploymentHandler
);
tokenApiRouter.post(
  '/api/deployments/:deploymentId/promote',
  requireScope('deployments:write'),
  validate(deploymentIdParamSchema),
  promoteDeploymentHandler
);
tokenApiRouter.post(
  '/api/deployments/:deploymentId/stop',
  requireScope('deployments:write'),
  validate(deploymentIdParamSchema),
  stopDeploymentHandler
);

// env:read lists names; values of any kind need env:reveal (see listEnvVariablesHandler).
tokenApiRouter.get(
  '/api/projects/:projectId/env-variables',
  requireScope('env:read'),
  validate(listEnvVariablesQuerySchema),
  listEnvVariablesHandler
);
tokenApiRouter.post(
  '/api/env-variables/:envVariableId/reveal',
  requireScope('env:reveal'),
  revealEnvVariableRateLimiter,
  validate(envVariableIdParamSchema),
  revealEnvVariableHandler
);
