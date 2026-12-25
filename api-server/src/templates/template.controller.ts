import type { Request, Response } from 'express';
import * as templateService from './template.service';

export async function listTemplatesHandler(req: Request, res: Response) {
  res.status(200).json({ templates: await templateService.listTemplates(req.user!.id) });
}

export async function createFromTemplateHandler(req: Request, res: Response) {
  const repository = await templateService.createFromTemplate(req.user!.id, req.params.templateId as string, req.body, {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });
  res.status(201).json({ repository });
}
