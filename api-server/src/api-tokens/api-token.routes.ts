import { Router } from 'express';
import { createApiTokenRateLimiter } from '../middleware/rate-limiter.middleware';
import { validate } from '../middleware/validate.middleware';
import { createApiTokenHandler, listApiTokensHandler, revokeApiTokenHandler } from './api-token.controller';
import { apiTokenIdParamSchema, createApiTokenSchema } from './api-token.types';

/** Mounted at /api/tokens behind requireAuth: a token can never list, create or revoke tokens. */
export const apiTokensRouter = Router();
apiTokensRouter.get('/', listApiTokensHandler);
apiTokensRouter.post('/', createApiTokenRateLimiter, validate(createApiTokenSchema), createApiTokenHandler);
apiTokensRouter.delete('/:tokenId', validate(apiTokenIdParamSchema), revokeApiTokenHandler);
