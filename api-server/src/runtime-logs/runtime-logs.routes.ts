import { Router } from 'express';
import { runtimeLogsRateLimiter } from '../middleware/rate-limiter.middleware';
import { validate } from '../middleware/validate.middleware';
import { getRuntimeLogsHandler } from './runtime-logs.controller';
import { runtimeLogsQuerySchema } from './runtime-logs.types';

export const projectRuntimeLogsRouter = Router({ mergeParams: true });
projectRuntimeLogsRouter.get('/', runtimeLogsRateLimiter, validate(runtimeLogsQuerySchema), getRuntimeLogsHandler);
