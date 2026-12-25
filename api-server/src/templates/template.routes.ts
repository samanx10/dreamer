import { Router } from 'express';
import { createRepositoryRateLimiter } from '../middleware/rate-limiter.middleware';
import { validate } from '../middleware/validate.middleware';
import { createFromTemplateHandler, listTemplatesHandler } from './template.controller';
import { createFromTemplateSchema } from './template.types';

/** Mounted at /api/templates in app.ts. requireAuth applied at the mount point. */
export const templatesRouter = Router();
templatesRouter.get('/', listTemplatesHandler);
templatesRouter.post(
  '/:templateId/repository',
  createRepositoryRateLimiter,
  validate(createFromTemplateSchema),
  createFromTemplateHandler
);
