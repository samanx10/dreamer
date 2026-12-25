import type { Request, Response } from 'express';
import type { AuditMeta } from '../lib/audit';
import { getMe } from '../auth/auth.service';
import * as apiTokenService from './api-token.service';

function auditMeta(req: Request): AuditMeta {
  return { ipAddress: req.ip, userAgent: req.headers['user-agent'] };
}

export async function listApiTokensHandler(req: Request, res: Response) {
  res.status(200).json({ apiTokens: await apiTokenService.listApiTokens(req.user!.id) });
}

/** Body: { token, apiToken }. The only response that ever contains the raw token (with POST /api/cli/login/token). */
export async function createApiTokenHandler(req: Request, res: Response) {
  const result = await apiTokenService.createApiToken(req.user!.id, req.body, 'dashboard', auditMeta(req));
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json(result);
}

export async function revokeApiTokenHandler(req: Request, res: Response) {
  await apiTokenService.revokeApiToken(req.params.tokenId as string, req.user!.id, auditMeta(req));
  res.status(204).send();
}

/** Token requests only: who this token belongs to and what it can do. */
export async function whoamiHandler(req: Request, res: Response) {
  const { id, name, email } = await getMe(req.user!.id);
  res.status(200).json({ user: { id, name, email }, token: req.apiToken });
}
