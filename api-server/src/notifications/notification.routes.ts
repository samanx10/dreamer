import { Router } from 'express';
import { notificationSendRateLimiter, notificationWriteRateLimiter } from '../middleware/rate-limiter.middleware';
import { validate } from '../middleware/validate.middleware';
import {
  createChannelHandler,
  deleteChannelHandler,
  listChannelsHandler,
  listDeliveriesHandler,
  listNotificationsHandler,
  markReadHandler,
  redeliverHandler,
  rotateSecretHandler,
  sendTestHandler,
  updateChannelHandler,
} from './notification.controller';
import {
  channelParamSchema,
  createChannelSchema,
  deliveryParamSchema,
  listChannelsSchema,
  listDeliveriesSchema,
  listNotificationsSchema,
  markReadSchema,
  updateChannelSchema,
} from './notification.types';

/** Mounted by project.routes.ts at /api/projects/:projectId/notifications. */
export const projectNotificationsRouter = Router({ mergeParams: true });
projectNotificationsRouter.get('/channels', validate(listChannelsSchema), listChannelsHandler);
projectNotificationsRouter.post('/channels', notificationWriteRateLimiter, validate(createChannelSchema), createChannelHandler);
projectNotificationsRouter.patch('/channels/:channelId', notificationWriteRateLimiter, validate(updateChannelSchema), updateChannelHandler);
projectNotificationsRouter.delete('/channels/:channelId', validate(channelParamSchema), deleteChannelHandler);
projectNotificationsRouter.post('/channels/:channelId/rotate-secret', notificationWriteRateLimiter, validate(channelParamSchema), rotateSecretHandler);
projectNotificationsRouter.post('/channels/:channelId/test', notificationSendRateLimiter, validate(channelParamSchema), sendTestHandler);
projectNotificationsRouter.get('/deliveries', validate(listDeliveriesSchema), listDeliveriesHandler);
projectNotificationsRouter.post('/deliveries/:deliveryId/redeliver', notificationSendRateLimiter, validate(deliveryParamSchema), redeliverHandler);

/** The signed-in user's own bell, mounted at /api/notifications. */
export const notificationsRouter = Router();
notificationsRouter.get('/', validate(listNotificationsSchema), listNotificationsHandler);
notificationsRouter.post('/read', validate(markReadSchema), markReadHandler);
