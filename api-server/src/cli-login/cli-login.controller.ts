import type { Request, Response } from 'express';
import type { AuditMeta } from '../lib/audit';
import * as cliLoginService from './cli-login.service';

function auditMeta(req: Request): AuditMeta {
  return { ipAddress: req.ip, userAgent: req.headers['user-agent'] };
}

export async function startCliLoginHandler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json(await cliLoginService.startCliLogin(req.body.deviceName, req.ip));
}

export async function pollCliLoginHandler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(await cliLoginService.pollCliLogin(req.body.deviceCode, auditMeta(req)));
}

export async function getCliLoginRequestHandler(req: Request, res: Response) {
  res.status(200).json({ request: await cliLoginService.getCliLoginRequest(req.params.userCode as string, req.ip) });
}

export async function approveCliLoginHandler(req: Request, res: Response) {
  await cliLoginService.approveCliLogin(req.params.userCode as string, req.user!.id, req.body, auditMeta(req));
  res.status(204).send();
}

export async function denyCliLoginHandler(req: Request, res: Response) {
  await cliLoginService.denyCliLogin(req.params.userCode as string, req.user!.id, auditMeta(req));
  res.status(204).send();
}
