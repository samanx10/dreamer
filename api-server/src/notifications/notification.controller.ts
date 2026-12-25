import type { Request, Response } from 'express';
import type { AuditMeta } from '../lib/audit';
import * as channels from './channels.service';
import * as inbox from './inbox.service';
import type { ListDeliveriesInput } from './notification.types';

function auditMeta(req: Request): AuditMeta {
  return { ipAddress: req.ip, userAgent: req.headers['user-agent'] };
}

/** Validated by the route's schema. */
function param(req: Request, name: string): string {
  return req.params[name] as string;
}

export async function listChannelsHandler(req: Request, res: Response) {
  res.json({ channels: await channels.listChannels(param(req, 'projectId'), req.user!.id) });
}

export async function createChannelHandler(req: Request, res: Response) {
  res.status(201).json(await channels.createChannel(param(req, 'projectId'), req.user!.id, req.body, auditMeta(req)));
}

export async function updateChannelHandler(req: Request, res: Response) {
  const channel = await channels.updateChannel(param(req, 'projectId'), param(req, 'channelId'), req.user!.id, req.body, auditMeta(req));
  res.json({ channel });
}

export async function deleteChannelHandler(req: Request, res: Response) {
  await channels.deleteChannel(param(req, 'projectId'), param(req, 'channelId'), req.user!.id, auditMeta(req));
  res.status(204).send();
}

export async function rotateSecretHandler(req: Request, res: Response) {
  res.json(await channels.rotateSecret(param(req, 'projectId'), param(req, 'channelId'), req.user!.id, auditMeta(req)));
}

export async function sendTestHandler(req: Request, res: Response) {
  res.json({ delivery: await channels.sendTest(param(req, 'projectId'), param(req, 'channelId'), req.user!.id) });
}

export async function listDeliveriesHandler(req: Request, res: Response) {
  res.json(await channels.listDeliveries(param(req, 'projectId'), req.user!.id, req.query as unknown as ListDeliveriesInput));
}

export async function redeliverHandler(req: Request, res: Response) {
  const delivery = await channels.redeliver(param(req, 'projectId'), param(req, 'deliveryId'), req.user!.id, auditMeta(req));
  res.status(202).json({ delivery });
}

export async function listNotificationsHandler(req: Request, res: Response) {
  res.json(await inbox.listNotifications(req.user!.id, req.query as unknown as { cursor?: string; limit: number }));
}

export async function markReadHandler(req: Request, res: Response) {
  res.json(await inbox.markRead(req.user!.id, req.body));
}
