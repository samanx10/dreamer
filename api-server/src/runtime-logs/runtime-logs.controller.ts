import type { Request, Response } from 'express';
import { getRuntimeLogs } from './runtime-logs.service';
import type { RuntimeLogsQuery } from './runtime-logs.types';

export async function getRuntimeLogsHandler(req: Request, res: Response) {
  const logs = await getRuntimeLogs(req.params.projectId as string, req.user!.id, req.query as unknown as RuntimeLogsQuery);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ logs });
}
