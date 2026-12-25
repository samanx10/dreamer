import { Router } from 'express';
import { requireAuth } from '../auth/auth.middleware';
import {
  cliLoginAnswerRateLimiter,
  cliLoginPollRateLimiter,
  cliLoginStartRateLimiter,
} from '../middleware/rate-limiter.middleware';
import { validate } from '../middleware/validate.middleware';
import {
  approveCliLoginHandler,
  denyCliLoginHandler,
  getCliLoginRequestHandler,
  pollCliLoginHandler,
  startCliLoginHandler,
} from './cli-login.controller';
import { approveCliLoginSchema, pollCliLoginSchema, startCliLoginSchema, userCodeParamSchema } from './cli-login.types';

/** Mounted at /api/cli/login. The first two are public: the CLI has no credentials yet. */
export const cliLoginRouter = Router();
cliLoginRouter.post('/', cliLoginStartRateLimiter, validate(startCliLoginSchema), startCliLoginHandler);
cliLoginRouter.post('/token', cliLoginPollRateLimiter, validate(pollCliLoginSchema), pollCliLoginHandler);

// The person approving, in the dashboard. Limited per account, so codes can't be guessed.
cliLoginRouter.get('/requests/:userCode', requireAuth, cliLoginAnswerRateLimiter, validate(userCodeParamSchema), getCliLoginRequestHandler);
cliLoginRouter.post(
  '/requests/:userCode/approve',
  requireAuth,
  cliLoginAnswerRateLimiter,
  validate(approveCliLoginSchema),
  approveCliLoginHandler
);
cliLoginRouter.post(
  '/requests/:userCode/deny',
  requireAuth,
  cliLoginAnswerRateLimiter,
  validate(userCodeParamSchema),
  denyCliLoginHandler
);
